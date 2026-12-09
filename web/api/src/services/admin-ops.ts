// Tổng quan và hệ thống quản trị (FR-WEB-48, 51; PSC-WEB-17; DTO-WEB-13, 15; EP-WEB-44, 45). T-0078.
// Lệch CR-14: chưa có share_links (W4) nên bỏ cảnh báo link_open_long; chi phí AI là phần ai-gateway (self_paid=false).
import { and, eq, gt, inArray, sql } from 'drizzle-orm';

import type { Db } from '../db/client.js';
import { jobs, opsHeartbeats, quotas, storageUsage, usageRecords, users, workerStatus } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import { dayVN } from './quota.js';

export type AlertKind = 'worker_down' | 'job_fail_env' | 'quota_high' | 'backup_late' | 'storage_high';
export interface Alert {
  kind: AlertKind;
  severity: 'error' | 'warn' | 'info';
  params: Record<string, unknown>;
  link: string;
}

export interface AdminOverview {
  kpi: {
    activeUsers7d: number;
    jobs24h: { ok: number; fail: number; running: number; waiting: number };
    aiUsdToday: number;
    aiUsd7d: number;
    storagePct: number | null;
    apiP95Ms: number | null;
  };
  alerts: Alert[];
  at: string;
}

const RANK = { error: 0, warn: 1, info: 2 } as const;

async function sumAi(db: Db, fromDay: string): Promise<number> {
  const r = await db
    .select({ s: sql<string>`coalesce(sum(${usageRecords.costUsd}), 0)` })
    .from(usageRecords)
    .where(and(eq(usageRecords.selfPaid, false), sql`${usageRecords.day} >= ${fromDay}`));
  return Number(r[0]?.s ?? 0);
}

export async function overview(
  d: AppDeps,
  apiP95Ms: number | null,
  capacityBytes: number | null,
): Promise<AdminOverview> {
  const now = d.now();
  const active = await d.db
    .select({ n: sql<number>`count(*)::int` })
    .from(users)
    .where(gt(users.lastLoginAt, new Date(now - 7 * 86400_000)));
  const j = await d.db
    .select({ status: jobs.status, result: jobs.result, n: sql<number>`count(*)::int` })
    .from(jobs)
    .where(gt(jobs.createdAt, new Date(now - 86400_000)))
    .groupBy(jobs.status, jobs.result);
  const cnt = (f: (x: (typeof j)[number]) => boolean) => j.filter(f).reduce((t, x) => t + x.n, 0);
  const totalBytes = Number(
    (await d.db.select({ s: sql<string>`coalesce(sum(${storageUsage.bytes}), 0)` }).from(storageUsage))[0]?.s ?? 0,
  );
  const storagePct = capacityBytes ? totalBytes / capacityBytes : null;
  const alerts: Alert[] = [];

  for (const w of await d.db.select().from(workerStatus)) {
    const late = now - w.heartbeatAt.getTime() > 90_000;
    if (!w.ready || late)
      alerts.push({
        kind: 'worker_down',
        severity: 'error',
        params: { workerId: w.workerId, ready: w.ready, lateS: Math.round((now - w.heartbeatAt.getTime()) / 1000) },
        link: '/admin/system',
      });
  }
  const env = cnt((x) => x.status === 'Loi' && x.result === 'fail_env');
  if (env > 0)
    alerts.push({ kind: 'job_fail_env', severity: 'warn', params: { n: env }, link: '/admin/jobs?status=Loi' });

  // Hạn mức AI ≥ 80% hôm nay (chỉ phần máy chủ trả).
  const today = dayVN(now);
  const used = await d.db
    .select({ userId: usageRecords.userId, s: sql<string>`sum(${usageRecords.costUsd})` })
    .from(usageRecords)
    .where(and(eq(usageRecords.day, today), eq(usageRecords.selfPaid, false)))
    .groupBy(usageRecords.userId);
  if (used.length > 0) {
    const q = await d.db.select().from(quotas);
    const lim = (u: string) =>
      Number((q.find((x) => x.userId === u) ?? q.find((x) => x.userId === '*'))?.aiUsdPerDay ?? 5);
    for (const u of used) {
      if (!u.userId) continue;
      const pct = Number(u.s) / lim(u.userId);
      if (pct >= 0.8)
        alerts.push({
          kind: 'quota_high',
          severity: pct >= 1 ? 'error' : 'warn',
          params: { userId: u.userId, pct: Math.round(pct * 100) },
          link: '/admin/quotas',
        });
    }
  }
  const hb = await d.db
    .select()
    .from(opsHeartbeats)
    .where(inArray(opsHeartbeats.key, ['backup.db', 'backup.objects']));
  const lateMs = { 'backup.db': 26 * 3600_000, 'backup.objects': 8 * 86400_000 } as Record<string, number>;
  for (const key of ['backup.db', 'backup.objects']) {
    const h = hb.find((x) => x.key === key);
    if (!h || !h.ok || now - h.at.getTime() > (lateMs[key] ?? 0))
      alerts.push({
        kind: 'backup_late',
        severity: 'error',
        params: { key, at: h?.at.toISOString() ?? null, ok: h?.ok ?? null },
        link: '/admin/system',
      });
  }
  if (storagePct !== null && storagePct > 0.8)
    alerts.push({
      kind: 'storage_high',
      severity: 'warn',
      params: { pct: Math.round(storagePct * 100) },
      link: '/admin/system',
    });
  alerts.sort((a, b) => RANK[a.severity] - RANK[b.severity]);

  return {
    kpi: {
      activeUsers7d: active[0]?.n ?? 0,
      jobs24h: {
        ok: cnt((x) => x.status === 'Xong'),
        fail: cnt((x) => x.status === 'Loi'),
        running: cnt((x) => x.status === 'DangChay'),
        waiting: cnt((x) => x.status === 'Cho'),
      },
      aiUsdToday: await sumAi(d.db, today),
      aiUsd7d: await sumAi(d.db, dayVN(now - 6 * 86400_000)),
      storagePct,
      apiP95Ms,
    },
    alerts,
    at: new Date(now).toISOString(),
  };
}

export async function system(d: AppDeps, apiP95Ms: number | null, capacityBytes: number | null) {
  const workers = await d.db.select().from(workerStatus);
  const byStatus = await d.db
    .select({ status: jobs.status, n: sql<number>`count(*)::int` })
    .from(jobs)
    .groupBy(jobs.status);
  const avg = await d.db
    .select({
      type: jobs.type,
      s: sql<string>`avg(extract(epoch from (${jobs.finishedAt} - ${jobs.startedAt})))`,
    })
    .from(jobs)
    .where(and(eq(jobs.result, 'ok'), gt(jobs.finishedAt, new Date(d.now() - 7 * 86400_000))))
    .groupBy(jobs.type);
  const byOwner = await d.db
    .select({ ownerId: storageUsage.ownerId, bytes: sql<string>`sum(${storageUsage.bytes})` })
    .from(storageUsage)
    .groupBy(storageUsage.ownerId);
  const hb = await d.db.select().from(opsHeartbeats);
  const at = (k: string) => hb.find((h) => h.key === k)?.at.toISOString() ?? null;
  return {
    workers: workers.map((w) => ({ ...w, heartbeatAt: w.heartbeatAt.toISOString() })),
    jobs: {
      byStatus: Object.fromEntries(byStatus.map((r) => [r.status, r.n])),
      avgDurationSByType7d: Object.fromEntries(avg.map((r) => [r.type, Math.round(Number(r.s))])),
    },
    storage: {
      totalBytes: byOwner.reduce((t, r) => t + Number(r.bytes), 0),
      capacityBytes,
      byOwner: byOwner.map((r) => ({ ownerId: r.ownerId, bytes: Number(r.bytes) })),
    },
    backup: { dbAt: at('backup.db'), objectsAt: at('backup.objects'), drillAt: at('restore.drill') },
    apiP95Ms,
  };
}
