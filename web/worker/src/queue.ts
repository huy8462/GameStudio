// Hàng đợi trên bảng jobs (ADR-039; PSC-WEB-03 phía worker; STM-WEB-01; TBL-WEB-13…16, 27, 29). T-0075.
// SQL thuần qua SqlClient (pg.Pool hoặc PGlite cùng giao diện query(text, params) → {rows}). Không import web/api.
import { monotonicFactory } from 'ulid';

import type { JobParams, JobType } from '@gamestudio/web-shared';

export interface SqlClient {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export interface JobRow {
  id: string;
  game_id: string;
  type: JobType;
  params: JobParams;
  attempt: number;
  data_version: number;
  snapshot_ref: string;
  requested_by: string;
  cancel_requested: boolean;
}

export const LEASE_S = 120;
/** Thử lại job lỗi môi trường: trễ 30 s rồi 120 s, tối đa 2 lần (FR-WEB-40). */
export const RETRY_DELAYS_S = [30, 120];

/** Nhận một job Cho theo priority DESC, created_at; khoá hàng bằng SKIP LOCKED để nhiều worker không nhận trùng. */
export async function claim(db: SqlClient, workerId: string, types: readonly JobType[]): Promise<JobRow | null> {
  const r = await db.query<JobRow>(
    `UPDATE jobs SET status = 'DangChay', worker_id = $1, started_at = now(), updated_at = now(),
        lease_until = now() + make_interval(secs => ${LEASE_S})
     WHERE id = (SELECT id FROM jobs WHERE status = 'Cho' AND run_after <= now() AND type = ANY($2::text[])
                 AND cancel_requested = false
                 ORDER BY priority DESC, created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING id, game_id, type, params, attempt, data_version, snapshot_ref, requested_by, cancel_requested`,
    [workerId, [...types]],
  );
  const j = r.rows[0] ?? null;
  if (j) await emit(db, `game:${j.game_id}`, 'job.started', { jobId: j.id, type: j.type });
  return j;
}

/** Gia hạn lease + đọc cờ huỷ. */
export async function heartbeatJob(db: SqlClient, jobId: string): Promise<{ cancel: boolean }> {
  const r = await db.query<{ cancel_requested: boolean }>(
    `UPDATE jobs SET lease_until = now() + make_interval(secs => ${LEASE_S}) WHERE id = $1 RETURNING cancel_requested`,
    [jobId],
  );
  return { cancel: r.rows[0]?.cancel_requested ?? true };
}

export async function setProgress(db: SqlClient, j: JobRow, progress: unknown): Promise<void> {
  await db.query(`UPDATE jobs SET progress = $2::jsonb, updated_at = now() WHERE id = $1`, [
    j.id,
    JSON.stringify(progress),
  ]);
  await emit(db, `job:${j.id}`, 'job.progress', progress);
  await emit(db, `game:${j.game_id}`, 'job.progress', { jobId: j.id, ...(progress as object) });
}

export type Outcome = 'ok' | 'fail_data' | 'fail_env' | 'cancelled';

export interface FinishInput {
  outcome: Outcome;
  error?: string | null;
  outputRef?: string | null;
  cacheHits?: number;
  reports?: { step: string; report: unknown }[];
}

/** Kết thúc job theo STM-WEB-01; fail_env còn lượt → về Cho với run_after trễ. Trả trạng thái cuối. */
export async function finish(db: SqlClient, j: JobRow, f: FinishInput): Promise<'Xong' | 'Loi' | 'DaHuy' | 'Cho'> {
  if (f.outcome === 'fail_env' && j.attempt < RETRY_DELAYS_S.length) {
    await db.query(
      `UPDATE jobs SET status = 'Cho', attempt = attempt + 1, worker_id = NULL, lease_until = NULL, error = $2,
          run_after = now() + make_interval(secs => $3::int), updated_at = now() WHERE id = $1`,
      [j.id, f.error ?? null, RETRY_DELAYS_S[j.attempt]],
    );
    await emit(db, `game:${j.game_id}`, 'job.retry', { jobId: j.id, attempt: j.attempt + 1 });
    return 'Cho';
  }
  const status = f.outcome === 'ok' ? 'Xong' : f.outcome === 'cancelled' ? 'DaHuy' : 'Loi';
  await db.query(
    `UPDATE jobs SET status = $2, result = $3, error = $4, output_ref = $5, cache_hits = $6, finished_at = now(),
        lease_until = NULL, updated_at = now(),
        progress = CASE WHEN $2 = 'Xong' THEN jsonb_set(progress, '{pct}', '100') ELSE progress END
     WHERE id = $1`,
    [j.id, status, f.outcome, f.error ?? null, f.outputRef ?? null, f.cacheHits ?? 0],
  );
  for (const r of f.reports ?? [])
    await db.query(
      `INSERT INTO job_reports (job_id, step, report) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (job_id, step) DO UPDATE SET report = EXCLUDED.report`,
      [j.id, r.step, JSON.stringify(r.report)],
    );
  const done = { jobId: j.id, type: j.type, status, result: f.outcome }; // W3: type để editor xoá nhãn "cần build"
  await emit(db, `job:${j.id}`, 'job.done', done);
  await emit(db, `game:${j.game_id}`, 'job.done', done);
  await db.query(`DELETE FROM game_status_cache WHERE game_id = $1`, [j.game_id]);
  await emit(db, `game:${j.game_id}`, 'status.changed', {});
  if (status !== 'DaHuy')
    await notifyUser(db, j.requested_by, status === 'Xong' ? 'job_done' : 'job_failed', j.game_id, {
      jobId: j.id,
      type: j.type,
      result: f.outcome,
    });
  return status;
}

/** Job DangChay quá lease (worker chết) → coi như fail_env (PSC-WEB-03, TBL-WEB-16). */
export async function sweepExpired(db: SqlClient): Promise<number> {
  const r = await db.query<{ id: string }>(
    `UPDATE jobs SET status = CASE WHEN attempt < $1 THEN 'Cho' ELSE 'Loi' END,
        result = CASE WHEN attempt < $1 THEN NULL ELSE 'fail_env' END,
        attempt = CASE WHEN attempt < $1 THEN attempt + 1 ELSE attempt END,
        run_after = now() + interval '30 seconds', worker_id = NULL, lease_until = NULL,
        error = 'worker mất nhịp', updated_at = now(),
        finished_at = CASE WHEN attempt < $1 THEN NULL ELSE now() END
     WHERE status = 'DangChay' AND lease_until < now() RETURNING id`,
    [RETRY_DELAYS_S.length],
  );
  return r.rows.length;
}

export async function emit(db: SqlClient, channel: string, type: string, payload: unknown): Promise<void> {
  await db.query(`INSERT INTO events_outbox (channel, type, payload) VALUES ($1, $2, $3::jsonb)`, [
    channel,
    type,
    JSON.stringify(payload ?? {}),
  ]);
}

const nid = monotonicFactory();

/** PSC-WEB-11 rút gọn: gộp tin cùng group_key chưa đọc trong 5 phút. */
export async function notifyUser(
  db: SqlClient,
  userId: string,
  kind: string,
  gameId: string | null,
  payload: Record<string, unknown>,
): Promise<void> {
  const group = `${kind}:${gameId ?? '-'}`;
  const upd = await db.query(
    `UPDATE notifications SET count = count + 1, payload = $3::jsonb
     WHERE user_id = $1 AND group_key = $2 AND read_at IS NULL AND created_at > now() - interval '5 minutes' RETURNING id`,
    [userId, group, JSON.stringify(payload)],
  );
  if (upd.rows.length === 0)
    await db.query(
      `INSERT INTO notifications (id, user_id, kind, game_id, payload, group_key) VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
      [nid(), userId, kind, gameId, JSON.stringify(payload), group],
    );
  await emit(db, `user:${userId}`, 'notification', { kind });
}

export async function setStorage(db: SqlClient, gameId: string, bytes: number): Promise<void> {
  await db.query(
    `INSERT INTO storage_usage (game_id, owner_id, bytes, updated_at)
     SELECT id, owner_id, $2, now() FROM games WHERE id = $1
     ON CONFLICT (game_id) DO UPDATE SET bytes = EXCLUDED.bytes, owner_id = EXCLUDED.owner_id, updated_at = now()`,
    [gameId, bytes],
  );
}

export async function upsertWorker(
  db: SqlClient,
  w: { id: string; host: string; ready: boolean; doctor: unknown; slots: unknown; version: string },
): Promise<void> {
  await db.query(
    `INSERT INTO worker_status (worker_id, host, doctor, ready, slots, heartbeat_at, version)
     VALUES ($1, $2, $3::jsonb, $4, $5::jsonb, now(), $6)
     ON CONFLICT (worker_id) DO UPDATE SET host = EXCLUDED.host, doctor = EXCLUDED.doctor, ready = EXCLUDED.ready,
       slots = EXCLUDED.slots, heartbeat_at = now(), version = EXCLUDED.version`,
    [w.id, w.host, JSON.stringify(w.doctor), w.ready, JSON.stringify(w.slots), w.version],
  );
}
