// Hạn mức (MOD-WEB-16; FR-WEB-06, 07; AC-08-07; PSC-WEB-05; TBL-WEB-19, 21, 29). T-0076.
// CR-13/CR-14: USD/ngày chỉ tính dịch vụ ai-gateway (Gemini, ElevenLabs; self_paid=false); Claude tự trả, chỉ thống kê.
// ≥ 80%: cảnh báo (thông báo một lần/ngày/loại); 100%: chặn 429 ERR-WEB-05, ghi kiểm toán quota_block, báo quản trị.
import { and, eq, inArray, sql } from 'drizzle-orm';

import { AppError, type MyUsage } from '@gamestudio/web-shared';

import { games, jobs, notifications, quotas, storageUsage, usageRecords, users } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import { audit } from './audit.js';
import { notify } from './events.js';

export interface QuotaRow {
  aiUsdPerDay: number;
  concurrentJobs: number;
  storageGb: number;
  maxGames: number;
}
const DEFAULTS: QuotaRow = { aiUsdPerDay: 5, concurrentJobs: 2, storageGb: 20, maxGames: 20 };
const GB = 1024 ** 3;

/** Ngày theo giờ Việt Nam (PSC-WEB-05 dayVN). */
export const dayVN = (ms: number): string => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

export async function quotaOf(d: AppDeps, userId: string): Promise<QuotaRow> {
  const rows = await d.db
    .select()
    .from(quotas)
    .where(inArray(quotas.userId, [userId, '*']));
  const r = rows.find((x) => x.userId === userId) ?? rows.find((x) => x.userId === '*');
  if (!r) return DEFAULTS;
  return {
    aiUsdPerDay: Number(r.aiUsdPerDay),
    concurrentJobs: r.concurrentJobs,
    storageGb: r.storageGb,
    maxGames: r.maxGames,
  };
}

async function block(d: AppDeps, userId: string, kind: string, loai: string): Promise<never> {
  await audit(d, { userId, action: 'quota_block', objectType: 'user', objectId: userId, after: { kind } });
  const admins = await d.db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.status, 'HoatDong')));
  for (const a of admins)
    await notify(d, {
      userId: a.id,
      kind: 'quota_block',
      payload: { userId, kind },
      groupKey: `quota_block:${userId}:${kind}:${dayVN(d.now())}`,
    });
  throw new AppError('ERR-WEB-05', { loai });
}

async function warnOnce(d: AppDeps, userId: string, kind: string, pct: number): Promise<void> {
  const key = `quota_warn:${kind}:${dayVN(d.now())}`;
  const seen = await d.db
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.groupKey, key)))
    .limit(1);
  if (seen.length === 0)
    await notify(d, { userId, kind: 'quota_warn', payload: { kind, pct: Math.round(pct * 100) }, groupKey: key });
}

export async function storageBytes(d: AppDeps, ownerId: string): Promise<number> {
  const r = await d.db
    .select({ s: sql<string>`coalesce(sum(${storageUsage.bytes}), 0)` })
    .from(storageUsage)
    .where(eq(storageUsage.ownerId, ownerId));
  return Number(r[0]?.s ?? 0);
}

export async function activeJobs(d: AppDeps, userId: string): Promise<number> {
  const r = await d.db
    .select({ n: sql<number>`count(*)::int` })
    .from(jobs)
    .where(and(eq(jobs.requestedBy, userId), inArray(jobs.status, ['Cho', 'DangChay'])));
  return r[0]?.n ?? 0;
}

/** Trước khi tạo job: số job đồng thời của người tạo; dung lượng của chủ game. */
export async function checkJobQuota(d: AppDeps, requester: string, gameOwner: string): Promise<void> {
  const q = await quotaOf(d, requester);
  const n = await activeJobs(d, requester);
  if (n >= q.concurrentJobs) await block(d, requester, 'jobs', 'job đồng thời');
  const qo = gameOwner === requester ? q : await quotaOf(d, gameOwner);
  const bytes = await storageBytes(d, gameOwner);
  if (bytes >= qo.storageGb * GB) await block(d, gameOwner, 'storage', 'dung lượng');
  if (bytes >= 0.8 * qo.storageGb * GB) await warnOnce(d, gameOwner, 'storage', bytes / (qo.storageGb * GB));
}

/** Trước khi tạo/nhân bản/nhập game. */
export async function checkGameQuota(d: AppDeps, ownerId: string): Promise<void> {
  const q = await quotaOf(d, ownerId);
  const r = await d.db
    .select({ n: sql<number>`count(*)::int` })
    .from(games)
    .where(and(eq(games.ownerId, ownerId), inArray(games.status, ['DangLam', 'LuuTru'])));
  const n = r[0]?.n ?? 0;
  if (n >= q.maxGames) await block(d, ownerId, 'games', 'số game');
  if (n + 1 >= 0.8 * q.maxGames) await warnOnce(d, ownerId, 'games', (n + 1) / q.maxGames);
}

export async function aiUsedToday(d: AppDeps, userId: string): Promise<{ used: number; selfPaid: number }> {
  const r = await d.db
    .select({
      used: sql<string>`coalesce(sum(case when ${usageRecords.selfPaid} then 0 else ${usageRecords.costUsd} end), 0)`,
      self: sql<string>`coalesce(sum(case when ${usageRecords.selfPaid} then ${usageRecords.costUsd} else 0 end), 0)`,
    })
    .from(usageRecords)
    .where(and(eq(usageRecords.userId, userId), eq(usageRecords.day, dayVN(d.now()))));
  return { used: Number(r[0]?.used ?? 0), selfPaid: Number(r[0]?.self ?? 0) };
}

/** OIU-WEB-04 GET /api/me/usage (SCR-WEB-03). */
export async function myUsage(d: AppDeps, userId: string): Promise<MyUsage> {
  const q = await quotaOf(d, userId);
  const ai = await aiUsedToday(d, userId);
  const active = await activeJobs(d, userId);
  const bytes = await storageBytes(d, userId);
  const g = await d.db
    .select({ n: sql<number>`count(*)::int` })
    .from(games)
    .where(and(eq(games.ownerId, userId), inArray(games.status, ['DangLam', 'LuuTru'])));
  const count = g[0]?.n ?? 0;
  const warn: MyUsage['warn'] = [];
  if (ai.used >= 0.8 * q.aiUsdPerDay) warn.push('ai');
  if (active >= 0.8 * q.concurrentJobs) warn.push('jobs');
  if (bytes >= 0.8 * q.storageGb * GB) warn.push('storage');
  if (count >= 0.8 * q.maxGames) warn.push('games');
  return {
    day: dayVN(d.now()),
    ai: { usedUsd: ai.used, limitUsd: q.aiUsdPerDay, selfPaidUsd: ai.selfPaid },
    jobs: { active, limit: q.concurrentJobs },
    storage: { bytes, limitBytes: q.storageGb * GB },
    games: { count, limit: q.maxGames },
    warn,
  };
}
