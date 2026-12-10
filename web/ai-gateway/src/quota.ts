// Hạn mức chi phí AI/ngày ở cổng AI (FR-WEB-06, 07; AC-08-07; PSC-WEB-05; CR-14 §3): chỉ tính usage_records
// self_paid=false (Gemini, ElevenLabs). ≥ 80%: báo người dùng một lần/ngày; ≥ 100%: chặn 429 ERR-WEB-05, kiểm toán
// quota_block, thông báo người dùng và mọi quản trị. Cổng không giữ phiên người dùng: userId do api/worker gửi kèm.

/** Truy vấn tham số hoá (pg hoặc PGlite); khai ở đây để server.ts và quota.ts không phụ thuộc vòng (T-0088 sửa depcruise). */
export interface Sql {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export const vnDay = (ms: number): string => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

export interface QuotaCtx {
  sql: Sql;
  now: () => number;
  newId: () => string;
}

async function limitOf(c: QuotaCtx, userId: string): Promise<number> {
  const rows = (
    await c.sql.query<{ user_id: string; ai_usd_per_day: string }>(
      `select user_id, ai_usd_per_day from quotas where user_id in ($1, '*')`,
      [userId],
    )
  ).rows;
  const r = rows.find((x) => x.user_id === userId) ?? rows.find((x) => x.user_id === '*');
  return r ? Number(r.ai_usd_per_day) : 5;
}

async function usedToday(c: QuotaCtx, userId: string): Promise<number> {
  const r = await c.sql.query<{ s: string }>(
    `select coalesce(sum(cost_usd), 0) as s from usage_records where user_id = $1 and day = $2 and not self_paid`,
    [userId, vnDay(c.now())],
  );
  return Number(r.rows[0]?.s ?? 0);
}

/** Ghi thông báo (gộp theo groupKey trong ngày) và sự kiện SSE cho người nhận. */
async function notifyOnce(c: QuotaCtx, to: string, kind: string, payload: object, groupKey: string): Promise<void> {
  const seen = await c.sql.query(`select 1 from notifications where user_id = $1 and group_key = $2 limit 1`, [
    to,
    groupKey,
  ]);
  if (seen.rows.length > 0) return;
  await c.sql.query(
    `insert into notifications (id, user_id, kind, payload, group_key, created_at)
     values ($1, $2, $3, $4, $5, to_timestamp($6 / 1000.0))`,
    [c.newId(), to, kind, JSON.stringify(payload), groupKey, c.now()],
  );
  await c.sql.query(`insert into events_outbox (channel, type, payload) values ($1, 'notification', $2)`, [
    `user:${to}`,
    JSON.stringify({ kind }),
  ]);
}

/** Trả true nếu được gọi; false nếu đã chạm hạn mức (đã ghi kiểm toán + thông báo). */
export async function checkAiQuota(c: QuotaCtx, userId: string): Promise<boolean> {
  const [limit, used] = await Promise.all([limitOf(c, userId), usedToday(c, userId)]);
  const day = vnDay(c.now());
  if (used >= limit) {
    const key = `quota_block:${userId}:ai:${day}`;
    const first = (await c.sql.query(`select 1 from notifications where group_key = $1 limit 1`, [key])).rows.length;
    if (first === 0)
      await c.sql.query(
        `insert into audit_log (user_id, action, object_type, object_id, after) values ($1, 'quota_block', 'user', $1, $2)`,
        [userId, JSON.stringify({ kind: 'ai', usedUsd: used, limitUsd: limit })],
      );
    await notifyOnce(c, userId, 'quota_block', { kind: 'ai' }, key);
    const admins = await c.sql.query<{ id: string }>(
      `select id from users where role = 'admin' and status = 'HoatDong'`,
    );
    for (const a of admins.rows) await notifyOnce(c, a.id, 'quota_block', { userId, kind: 'ai' }, key);
    return false;
  }
  if (used >= 0.8 * limit)
    await notifyOnce(
      c,
      userId,
      'quota_warn',
      { kind: 'ai', pct: Math.round((used / limit) * 100) },
      `quota_warn:ai:${day}`,
    );
  return true;
}
