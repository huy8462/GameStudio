// Tiến độ game và Build phần thay đổi (MOD-WEB-36; FR-WEB-60…63, 68; FR-INT-34; PSC-WEB-19, 20; EP-WEB-52). T-0077.
// Dùng ĐÚNG mã của `engine status`/`build --stale` (planStaleFs + computeStatus, DDD-00 PSC-GEN-05): dựng thư mục tạm
// từ game_heads + chỉ mục cache của worker (private/cache/<gameId>/build/cache/index.json); nguồn đếm lấy từ CSDL.
// Thư mục tạm phải giống hệt thư mục worker build (inputHash băm byte tệp data/ và assets/, tier của nút): ghi JSON
// cùng định dạng runner.ts, chép assets/ bằng restoreAssets, tier lấy từ lần build thành công gần nhất. Lệch một trong
// ba thì mọi bước báo cũ ngay sau build (lỗi thấy ở G-W2 m3, 10/12/2026).
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { and, desc, eq, inArray, max, sql } from 'drizzle-orm';

import { checkEngineVersion, planStaleFs } from '@gamestudio/cli/lib';
import { computeStatus, summarizeVi, type StatusReport } from '@gamestudio/status';
import type { DryRunRes, TierId } from '@gamestudio/web-shared';
import { restoreAssets } from '@gamestudio/web-worker';

import type { Db } from '../db/client.js';
import { briefVersions, gameStatusCache, intakeSessions, jobs } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import { readHead } from './versions.js';

export interface StatusView {
  report: StatusReport;
  summary: string[];
  cached: boolean;
}

const DATA_KEY = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_.-]+)*\.json$/;

/** Thư mục game tạm: data/<tệp> + build/cache/index.json. Trả hàm dọn. */
async function materialize(d: AppDeps, gameId: string, data: Record<string, unknown>) {
  const dir = mkdtempSync(join(tmpdir(), 'gs-status-'));
  for (const [k, v] of Object.entries(data)) {
    if (!DATA_KEY.test(k) || k.split('/').includes('..')) continue;
    const p = join(dir, 'data', k);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, JSON.stringify(v, null, 2) + '\n'); // cùng định dạng worker (runner.ts writeGame)
  }
  await restoreAssets(d.objects, gameId, join(dir, 'assets'));
  const idx = await d.objects.get(`private/cache/${gameId}/build/cache/index.json`);
  if (idx) {
    mkdirSync(join(dir, 'build', 'cache'), { recursive: true });
    writeFileSync(join(dir, 'build', 'cache', 'index.json'), idx);
  }
  return { dir };
}

/** Tier của lần build thành công gần nhất (null nếu build không nêu tier); chưa build thì null. */
async function lastBuildTier(db: Db, gameId: string): Promise<TierId | undefined> {
  const r = await db
    .select({ tier: sql<string | null>`${jobs.params}->>'tier'` })
    .from(jobs)
    .where(and(eq(jobs.gameId, gameId), eq(jobs.type, 'build'), eq(jobs.result, 'ok')))
    .orderBy(desc(jobs.finishedAt))
    .limit(1);
  return (r[0]?.tier ?? undefined) as TierId | undefined;
}

function plan(d: AppDeps, dir: string, tier?: TierId) {
  const r = planStaleFs({
    gameDir: dir,
    stepsDir: d.config.stepsDir ?? 'engine/build/steps',
    ...(tier ? { tier } : {}),
  });
  if (!r.ok) throw new Error(`planStale: ${r.error.message}`);
  return r.value;
}

/** PSC-WEB-20 dryRun: danh sách bước cũ + ước lượng, không tạo job. */
export async function dryRunStale(d: AppDeps, gameId: string, tier?: TierId): Promise<DryRunRes> {
  const head = await readHead(d.db, gameId);
  const m = await materialize(d, gameId, head.data);
  try {
    const p = plan(d, m.dir, tier ?? (await lastBuildTier(d.db, gameId)));
    const total = p.items.reduce((t, s) => t + s.estS, 0);
    return {
      steps: p.items.map((s) => ({ step: s.step, zone: s.zone, tier: s.tier, reason: s.reason, estS: s.estS })),
      estimateMinutes: p.items.length === 0 ? 0 : Math.max(1, Math.ceil(total / 60)),
    };
  } finally {
    rmSync(m.dir, { recursive: true, force: true });
  }
}

async function sources(db: Db, gameId: string) {
  const brief = (
    await db
      .select({ n: briefVersions.n, status: briefVersions.status })
      .from(briefVersions)
      .where(and(eq(briefVersions.gameId, gameId), inArray(briefVersions.status, ['ChoXacNhan', 'DaXacNhan'])))
      .orderBy(desc(briefVersions.n))
      .limit(1)
  )[0];
  const failed = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(jobs)
    .where(
      and(
        eq(jobs.gameId, gameId),
        eq(jobs.status, 'Loi'),
        sql`not exists (select 1 from jobs r where r.retry_of = ${jobs.id})`,
      ),
    );
  const lastJob = await db
    .select({ t: max(jobs.updatedAt) })
    .from(jobs)
    .where(eq(jobs.gameId, gameId));
  // QA mới nhất theo zone: job qa xong (ok → pass, fail_data → fail).
  const qa = await db
    .select({ zone: sql<string>`${jobs.params}->>'zone'`, result: jobs.result, at: jobs.finishedAt })
    .from(jobs)
    .where(and(eq(jobs.gameId, gameId), eq(jobs.type, 'qa'), inArray(jobs.result, ['ok', 'fail_data'])))
    .orderBy(desc(jobs.finishedAt));
  const intake = (
    await db
      .select({ id: intakeSessions.id, status: intakeSessions.status })
      .from(intakeSessions)
      .where(and(eq(intakeSessions.gameId, gameId), eq(intakeSessions.status, 'ChoTraLoi')))
      .limit(1)
  )[0];
  return { brief, failed: failed[0]?.n ?? 0, lastJob: lastJob[0]?.t?.toISOString() ?? '-', qa, intake };
}

/** PSC-WEB-19 getStatus: đệm game_status_cache theo khoá (version, cache, job cuối); trượt → tính lại. */
export async function getStatus(d: AppDeps, gameId: string): Promise<StatusView> {
  const head = await readHead(d.db, gameId);
  const src = await sources(d.db, gameId);
  const idx = await d.objects.get(`private/cache/${gameId}/build/cache/index.json`);
  const idxHash = idx ? createHash('sha256').update(idx).digest('hex').slice(0, 16) : '-';
  const key = `${head.version}:${idxHash}:${src.lastJob}:${src.brief?.n ?? 0}${src.brief?.status ?? ''}`;
  const row = (await d.db.select().from(gameStatusCache).where(eq(gameStatusCache.gameId, gameId)))[0];
  if (row && row.key === key) {
    const report = row.report as StatusReport;
    return { report, summary: summarizeVi(report), cached: true };
  }
  const m = await materialize(d, gameId, head.data);
  let report: StatusReport;
  try {
    const p = plan(d, m.dir, await lastBuildTier(d.db, gameId));
    const seen = new Set<string>();
    const qaReports: { zone: string; result: 'pass' | 'fail'; buildHash: string }[] = [];
    for (const q of src.qa) {
      if (!q.zone || seen.has(q.zone)) continue;
      seen.add(q.zone);
      qaReports.push({ zone: q.zone, result: q.result === 'ok' ? 'pass' : 'fail', buildHash: '' });
    }
    report = computeStatus({
      gameId,
      dataVersion: head.version,
      brief: src.brief
        ? { status: src.brief.status === 'DaXacNhan' ? 'DaXacNhan' : 'ChoXacNhan', version: src.brief.n }
        : null,
      style: 'ChuaCo', // style bible: W3 (CR-14)
      zones: p.zones,
      nodes: p.nodes,
      cache: p.cache,
      stale: p.items,
      qaReports,
      publications: [], // xuất bản: W4
      pendingIntake: src.intake ? { sessionId: src.intake.id, pendingQuestions: 0 } : null,
      counts: {
        proposalsPending: 0, // đề xuất thay đổi: W3
        assetsPending: 0,
        jobsFailed: src.failed,
        missingProvenance: 0,
        versionsSincePublish: head.version,
      },
      canNangCap: checkEngineVersion(p.data, d.config.engineVersion ?? '0.1.0') !== undefined,
    });
  } finally {
    rmSync(m.dir, { recursive: true, force: true });
  }
  const values = {
    dataVersion: head.version,
    key,
    stage: report.stage,
    flags: report.flags,
    report,
    computedAt: new Date(d.now()),
  };
  await d.db
    .insert(gameStatusCache)
    .values({ gameId, ...values })
    .onConflictDoUpdate({ target: gameStatusCache.gameId, set: values });
  return { report, summary: summarizeVi(report), cached: false };
}
