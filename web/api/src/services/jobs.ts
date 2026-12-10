// Tạo, xem, huỷ job (MOD-WEB-14; FR-WEB-14, 40, 52; EP-WEB-16…19, 46; PSC-WEB-03 phần api; STM-WEB-01). T-0074.
// Hàng đợi nằm trên bảng jobs (ADR-039): job Cho được worker nhận theo priority DESC, created_at bằng FOR UPDATE SKIP LOCKED.
import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';

import {
  AppError,
  TIER_IDS,
  USER_JOB_TYPES,
  type CreateJobReq,
  type JobParams,
  type JobSnapshot,
  type JobType,
  type JobView,
} from '@gamestudio/web-shared';

import type { Db } from '../db/client.js';
import { briefVersions, chatMessages, jobReports, jobs, workerStatus } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { GameRow, SessionUser } from '../http/types.js';
import { emit, notify } from './events.js';
import { checkJobQuota } from './quota.js';
import { readHead } from './versions.js';

type JobRow = typeof jobs.$inferSelect;

/** Ước lượng mặc định (giây) khi chưa có lịch sử (PSC-WEB-03 DEFAULT_EST). */
export const DEFAULT_EST: Record<JobType, number> = {
  build: 600,
  qa: 300,
  bake: 1800,
  asset: 300,
  publish: 120,
  export: 120,
  import: 120,
  purge: 30,
  upgrade: 900,
};
const ZONE_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

export function toView(j: JobRow): JobView {
  return {
    id: j.id,
    gameId: j.gameId,
    type: j.type,
    params: j.params as JobParams,
    status: j.status,
    result: j.result,
    progress: j.progress as JobView['progress'],
    attempt: j.attempt,
    estimateS: j.estimateS,
    dataVersion: j.dataVersion,
    requestedBy: j.requestedBy,
    error: j.error,
    cacheHits: j.cacheHits,
    hasOutput: j.outputRef !== null,
    createdAt: j.createdAt.toISOString(),
    startedAt: j.startedAt?.toISOString() ?? null,
    finishedAt: j.finishedAt?.toISOString() ?? null,
  };
}

/** Kiểm tham số theo loại (không tin client): chỉ trường đã biết, zone/tier đúng dạng. */
export function parseCreate(body: unknown): CreateJobReq {
  const b = (body ?? {}) as Record<string, unknown>;
  const type = USER_JOB_TYPES.find((t) => t === b['type']);
  if (!type) throw new AppError('ERR-GEN-400', { chiTiet: `type ∈ ${USER_JOB_TYPES.join('|')}` }, '/type');
  const req: CreateJobReq = { type };
  if (b['zone'] !== undefined) {
    if (typeof b['zone'] !== 'string' || !ZONE_RE.test(b['zone']))
      throw new AppError('ERR-GEN-400', { chiTiet: 'zone sai dạng' }, '/zone');
    req.zone = b['zone'];
  }
  if (b['tier'] !== undefined) {
    const t = TIER_IDS.find((x) => x === b['tier']);
    if (!t) throw new AppError('ERR-GEN-400', { chiTiet: 'tier sai' }, '/tier');
    req.tier = t;
  }
  for (const k of ['stale', 'dryRun', 'skipBake'] as const)
    if (b[k] !== undefined) {
      if (typeof b[k] !== 'boolean') throw new AppError('ERR-GEN-400', { chiTiet: `${k} boolean` }, `/${k}`);
      req[k] = b[k];
    }
  if ((req.stale || req.dryRun) && type !== 'build')
    throw new AppError('ERR-GEN-400', { chiTiet: 'stale/dryRun chỉ cho build' });
  return req;
}

/** Trung vị thời lượng 20 job xong cùng loại (+zone) gần nhất; không có → DEFAULT_EST. */
export async function estimate(db: Db, type: JobType, zone?: string): Promise<number> {
  const rows = await db
    .select({ s: sql<number>`extract(epoch from (${jobs.finishedAt} - ${jobs.startedAt}))` })
    .from(jobs)
    .where(and(eq(jobs.type, type), eq(jobs.result, 'ok'), ...(zone ? [sql`${jobs.params}->>'zone' = ${zone}`] : [])))
    .orderBy(desc(jobs.finishedAt))
    .limit(20);
  const v = rows
    .map((r) => Number(r.s))
    .filter((x) => Number.isFinite(x) && x >= 0)
    .sort((a, b) => a - b);
  if (v.length === 0) return DEFAULT_EST[type];
  const m = v.length >> 1;
  return Math.max(1, Math.round(v.length % 2 ? (v[m] ?? 0) : ((v[m - 1] ?? 0) + (v[m] ?? 0)) / 2));
}

export const priorityOf = (type: JobType, estS: number, fast = false): number =>
  fast ? 100 : type === 'bake' ? 0 : 100 - Math.min(99, Math.floor(estS / 60));

export async function anyWorkerReady(d: AppDeps): Promise<boolean> {
  const r = await d.db
    .select({ id: workerStatus.workerId })
    .from(workerStatus)
    .where(and(eq(workerStatus.ready, true), gt(workerStatus.heartbeatAt, new Date(d.now() - 90_000))))
    .limit(1);
  return r.length > 0;
}

/** Ảnh chụp dữ liệu + brief mới nhất cho worker (IF-WEB-04 snapshotRef). */
async function snapshot(d: AppDeps, gameId: string): Promise<{ ref: string; version: number; hash: string }> {
  const head = await readHead(d.db, gameId);
  const b = (
    await d.db
      .select()
      .from(briefVersions)
      .where(eq(briefVersions.gameId, gameId))
      .orderBy(desc(briefVersions.n))
      .limit(1)
  )[0];
  const snap: JobSnapshot = {
    gameId,
    dataVersion: head.version,
    data: head.data,
    brief: b ? { n: b.n, md: b.briefMd, brief: b.brief, confirmed: b.status === 'DaXacNhan' } : null,
  };
  return { ref: await d.objects.putSnapshot(snap), version: head.version, hash: head.dataHash };
}

export interface CreateOpts {
  fast?: boolean;
  params?: JobParams;
  retryOf?: string;
  /** Người tạo thực (quản trị thử lại vẫn tính job cho người tạo gốc). */
  requestedBy?: string;
}

/** PSC-WEB-03 createJob. Trùng singletonKey với job đang chờ/chạy → trả job đó (không chạy trùng). */
export async function createJob(
  d: AppDeps,
  u: SessionUser,
  g: GameRow,
  type: JobType,
  o: CreateOpts = {},
): Promise<{ job: JobView; warning?: 'ERR-WEB-11'; reused?: boolean }> {
  const owner = o.requestedBy ?? u.id;
  await checkJobQuota(d, owner, g.ownerId);
  const params: JobParams = o.params ?? {};
  const snap = await snapshot(d, g.id);
  const est = await estimate(d.db, type, params.zone);
  const key = `${g.id}:${type}:${params.zone ?? '*'}:${params.tier ?? '*'}:${params.stale ? 'stale:' : ''}${snap.hash}`;
  const existing = (
    await d.db
      .select()
      .from(jobs)
      .where(and(eq(jobs.singletonKey, key), inArray(jobs.status, ['Cho', 'DangChay'])))
      .limit(1)
  )[0];
  if (existing) return { job: toView(existing), reused: true };
  const now = new Date(d.now());
  const id = d.newId();
  const row = (
    await d.db
      .insert(jobs)
      .values({
        id,
        gameId: g.id,
        type,
        params,
        requestedBy: owner,
        estimateS: est,
        priority: priorityOf(type, est, o.fast),
        dataVersion: snap.version,
        dataHash: snap.hash,
        snapshotRef: snap.ref,
        singletonKey: key,
        retryOf: o.retryOf ?? null,
        runAfter: now,
        createdAt: now,
        updatedAt: now,
        progress: { pct: 0, etaS: est },
      })
      .returning()
  )[0] as JobRow;
  // FR-WEB-14: thẻ job trong chat (kind 'job', ref_id = job id).
  await d.db.insert(chatMessages).values({
    id: d.newId(),
    gameId: g.id,
    authorId: u.id,
    kind: 'job',
    body: `Job ${type}${params.zone ? ` zone ${params.zone}` : ''}${params.stale ? ' (phần thay đổi)' : ''}`,
    refId: id,
    createdAt: now,
  });
  await emit(d.db, `game:${g.id}`, 'job.created', { jobId: id, type });
  const ready = await anyWorkerReady(d);
  return { job: toView(row), ...(ready ? {} : { warning: 'ERR-WEB-11' as const }) };
}

export async function getJob(db: Db, id: string): Promise<JobRow | null> {
  return (await db.select().from(jobs).where(eq(jobs.id, id)).limit(1))[0] ?? null;
}

export async function listGameJobs(db: Db, gameId: string, limit = 30): Promise<JobView[]> {
  const rows = await db.select().from(jobs).where(eq(jobs.gameId, gameId)).orderBy(desc(jobs.createdAt)).limit(limit);
  return rows.map(toView);
}

/** EP-WEB-18 / EP-WEB-46: Cho → DaHuy ngay; DangChay → cờ huỷ, worker SIGTERM → 20 s → SIGKILL. */
export async function cancelJob(d: AppDeps, j: JobRow, by: string, admin = false): Promise<{ status: string }> {
  if (j.status === 'Cho') {
    const r = await d.db
      .update(jobs)
      .set({ status: 'DaHuy', result: 'cancelled', finishedAt: new Date(d.now()), updatedAt: new Date(d.now()) })
      .where(and(eq(jobs.id, j.id), eq(jobs.status, 'Cho')))
      .returning({ id: jobs.id });
    if (r.length > 0) {
      await emit(d.db, `job:${j.id}`, 'job.done', { status: 'DaHuy' });
      await emit(d.db, `game:${j.gameId}`, 'job.done', { jobId: j.id, status: 'DaHuy' });
      if (admin && j.requestedBy !== by)
        await notify(d, {
          userId: j.requestedBy,
          kind: 'admin_job',
          gameId: j.gameId,
          payload: { jobId: j.id, action: 'cancel' },
          groupKey: `admin_job:${j.id}`,
        });
      return { status: 'DaHuy' };
    }
  }
  if (j.status === 'DangChay' || j.status === 'Cho') {
    await d.db
      .update(jobs)
      .set({ cancelRequested: true, updatedAt: new Date(d.now()) })
      .where(eq(jobs.id, j.id));
    return { status: 'DangHuy' };
  }
  throw new AppError('ERR-GEN-400', { chiTiet: `job đang ${j.status}` });
}

export async function jobReportsOf(db: Db, jobId: string): Promise<{ step: string; report: unknown }[]> {
  return db
    .select({ step: jobReports.step, report: jobReports.report })
    .from(jobReports)
    .where(eq(jobReports.jobId, jobId));
}

/** Build xong mới nhất của game (FR-WEB-16: khung xem trước nạp bản này). */
export async function latestBuild(db: Db, gameId: string): Promise<JobRow | null> {
  return (
    (
      await db
        .select()
        .from(jobs)
        .where(
          and(
            eq(jobs.gameId, gameId),
            eq(jobs.type, 'build'),
            eq(jobs.result, 'ok'),
            sql`${jobs.outputRef} is not null`,
          ),
        )
        .orderBy(desc(jobs.finishedAt))
        .limit(1)
    )[0] ?? null
  );
}
