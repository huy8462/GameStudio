// Chạy một job (PSC-WEB-03 run; SEQ-WEB-03, SEQ-WEB-09; FR-WEB-40, 41, 68; IF-WEB-04). T-0075.
// Thư mục tạm <work>/<jobId>/games/<gameId>: data/ từ snapshot, brief/v<n>/ (hash.txt chỉ khi đã xác nhận), build/ lấy lại
// từ kho (private/cache/<gameId>/build) để CLI bỏ qua bước trùng inputHash (FR-WEB-41). Xong: build/ → kho, gói packager
// của job → private/builds/<gameId>/<jobId>/ (giữ 3 bản mới nhất; khung xem trước nạp manifest.json ở đây), báo cáo → job_reports, dung lượng → storage_usage.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import type { JobSnapshot, JobStepProgress } from '@gamestudio/web-shared';
import type { ObjectStore } from '@gamestudio/web-shared/node';

import { ENGINE_VERSION, hasCachedStep, packagerOutDir } from '@gamestudio/cli/lib';

import { commandFor, outcomeOf, UnsupportedJob } from './commands.js';
import { restoreAssets } from './game-assets.js';
import { afterPublish, restorePrevious, runExport } from './publish.js';
import { finish, heartbeatJob, setProgress, setStorage, type JobRow, type SqlClient } from './queue.js';
import { runEngine } from './run-engine.js';

export interface WorkerDeps {
  db: SqlClient;
  objects: ObjectStore;
  /** Lệnh chạy engine, vd ['node', '/app/engine/cli/dist/main.js']. */
  engineBin: string[];
  workRoot: string;
  log: (o: object, msg: string) => void;
  /** Mili giây giữa hai lần gia hạn lease / đọc cờ huỷ (mặc định 30 s). */
  heartbeatMs?: number;
  killAfterMs?: number;
  /** Tìm gói chơi được trong build/ (mặc định: đầu ra packager mới nhất, @gamestudio/cli/lib). */
  locateOutput?: (buildDir: string) => string | null;
}

const KEEP_BUILDS = 3;
const DATA_KEY = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_.-]+)*\.json$/;

function writeGame(dir: string, s: JobSnapshot): void {
  for (const [k, v] of Object.entries(s.data)) {
    if (!DATA_KEY.test(k)) throw new UnsupportedJob(`tên tệp dữ liệu sai: ${k}`);
    const p = join(dir, 'data', k);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
  }
  if (s.brief) {
    const b = join(dir, 'brief', `v${s.brief.n}`);
    mkdirSync(b, { recursive: true });
    const json = JSON.stringify(s.brief.brief, null, 2) + '\n';
    writeFileSync(join(b, 'brief.json'), json);
    writeFileSync(join(b, 'game-brief.md'), s.brief.md);
    if (s.brief.confirmed)
      writeFileSync(join(b, 'hash.txt'), `sha256:${createHash('sha256').update(json).digest('hex')}\n`);
  }
}

function readDataDir(root: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const walk = (d: string) => {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n.endsWith('.json')) out[relative(root, p).split('\\').join('/')] = JSON.parse(readFileSync(p, 'utf8'));
    }
  };
  walk(root);
  return out;
}

function cacheHitsOf(report: unknown): number {
  const steps = (report as { steps?: { status?: string }[] } | null)?.steps;
  return Array.isArray(steps) ? steps.filter((s) => s.status === 'cache' || s.status === 'cached').length : 0;
}

/** Xoá vĩnh viễn game quá hạn thùng rác (FR-WEB-09, QT-WEB-06): kho đối tượng + hàng CSDL của game. */
async function purge(w: WorkerDeps, j: JobRow): Promise<void> {
  const g = await w.db.query<{ status: string }>(`SELECT status FROM games WHERE id = $1`, [j.game_id]);
  if (g.rows[0]?.status !== 'DaXoa') throw new UnsupportedJob('game không ở thùng rác');
  for (const k of [`private/builds/${j.game_id}`, `private/cache/${j.game_id}`, `private/upgrades/${j.game_id}`])
    await w.objects.remove(k);
  for (const t of [
    'game_versions',
    'game_heads',
    'brief_versions',
    'chat_messages',
    'storage_usage',
    'game_status_cache',
    'upgrade_candidates',
    'game_members',
  ])
    await w.db.query(`DELETE FROM ${t} WHERE game_id = $1`, [j.game_id]);
  await w.db.query(`DELETE FROM jobs WHERE game_id = $1 AND id <> $2`, [j.game_id, j.id]);
  await w.db.query(`DELETE FROM games WHERE id = $1`, [j.game_id]);
}

export async function runJob(w: WorkerDeps, j: JobRow): Promise<string> {
  const work = join(w.workRoot, j.id);
  const gameDir = join(work, 'games', j.game_id);
  const abort = new AbortController();
  const steps = new Map<string, JobStepProgress>();
  let lastPush = 0;
  const hb = setInterval(() => {
    heartbeatJob(w.db, j.id)
      .then((r) => r.cancel && abort.abort())
      .catch(() => undefined);
  }, w.heartbeatMs ?? 30_000);
  try {
    if (j.type === 'purge') {
      await purge(w, j);
      return await finish(w.db, j, { outcome: 'ok' });
    }
    if (j.type === 'export') {
      const snap0 = (await w.objects.getSnapshot(j.snapshot_ref)) as JobSnapshot;
      return await finish(w.db, j, { outcome: 'ok', outputRef: await runExport(w, j, snap0, ENGINE_VERSION) });
    }
    let argv: string[];
    try {
      argv = commandFor(j.type, j.params ?? {}, gameDir);
    } catch (e) {
      return await finish(w.db, j, { outcome: 'fail_data', error: (e as Error).message });
    }
    const snap = (await w.objects.getSnapshot(j.snapshot_ref)) as JobSnapshot;
    mkdirSync(gameDir, { recursive: true });
    writeGame(gameDir, snap);
    await restoreAssets(w.objects, j.game_id, join(gameDir, 'assets')); // T-0097: registry + asset cho engine
    await w.objects.getDir(`private/cache/${j.game_id}/build`, join(gameDir, 'build'));
    if (j.type === 'publish') await restorePrevious(w, j, gameDir);
    // T-0096 (CR-17): bỏ bake chỉ khi đã có bake cũ trong cache; build đầu (vd đường nhanh sau intake) mà bỏ bake thì
    // packager thiếu đầu vào lighting.bake → thoát 4. Khi đó chạy cả bake.
    if (
      argv.includes('--skip-bake') &&
      !hasCachedStep(join(gameDir, 'build'), 'lighting.bake', (j.params ?? {}).zone)
    ) {
      argv = argv.filter((a) => a !== '--skip-bake');
      w.log({ jobId: j.id }, 'chưa có bake cũ: build kèm bake');
    }
    if ((await heartbeatJob(w.db, j.id)).cancel) abort.abort();

    const run = await runEngine({
      bin: w.engineBin,
      argv,
      cwd: work,
      signal: abort.signal,
      ...(w.killAfterMs !== undefined ? { killAfterMs: w.killAfterMs } : {}),
      onProgress: (p) => {
        steps.set(`${p.step}@${p.zone ?? '-'}`, p);
        const now = Date.now();
        if (now - lastPush < 1000 && p.pct < 100) return; // gộp ≤ 1 lần/giây (PSC-WEB-03)
        lastPush = now;
        const all = [...steps.values()];
        const pct = Math.round(all.reduce((t, s) => t + s.pct, 0) / Math.max(1, all.length));
        void setProgress(w.db, j, { pct, current: `${p.step}@${p.zone ?? '-'}`, steps: all }).catch(() => undefined);
      },
    });
    const outcome = outcomeOf(run.code, run.aborted);
    const err = outcome === 'ok' ? null : (run.tail.slice(-5).join('\n') || `engine thoát ${run.code}`).slice(0, 2000);
    let outputRef: string | null = null;
    if (outcome === 'ok' && (j.type === 'build' || j.type === 'bake') && existsSync(join(gameDir, 'build'))) {
      await w.objects.putDir(`private/cache/${j.game_id}/build`, join(gameDir, 'build'));
      const pkg = (w.locateOutput ?? packagerOutDir)(join(gameDir, 'build'));
      if (pkg && existsSync(pkg)) {
        outputRef = `private/builds/${j.game_id}/${j.id}`;
        await w.objects.putDir(outputRef, pkg);
      }
      const all = await w.objects.list(`private/builds/${j.game_id}`);
      for (const old of all.slice(0, Math.max(0, all.length - KEEP_BUILDS)))
        await w.objects.remove(`private/builds/${j.game_id}/${old}`);
    }
    if (outcome === 'ok' && j.type === 'upgrade') await saveCandidate(w, j, run.report);
    if (outcome === 'ok' && j.type === 'publish') outputRef = await afterPublish(w, j, gameDir, work, run.report);
    const bytes =
      (await w.objects.bytes(`private/builds/${j.game_id}`)) + (await w.objects.bytes(`private/cache/${j.game_id}`));
    await setStorage(w.db, j.game_id, bytes);
    return await finish(w.db, j, {
      outcome,
      error: err,
      outputRef,
      cacheHits: cacheHitsOf(run.report),
      ...(run.report ? { reports: [{ step: j.type, report: run.report }] } : {}),
    });
  } catch (e) {
    w.log({ jobId: j.id, err: (e as Error).message }, 'job lỗi môi trường');
    return finish(w.db, j, { outcome: 'fail_env', error: (e as Error).message.slice(0, 500) });
  } finally {
    clearInterval(hb);
    rmSync(work, { recursive: true, force: true });
  }
}

/** SEQ-WEB-09: ứng viên nâng cấp → private/upgrades/…; tối đa 1 ứng viên chờ mỗi game (cũ thành 'bo'). */
async function saveCandidate(w: WorkerDeps, j: JobRow, report: unknown): Promise<void> {
  const dir = (report as { candidateDir?: string } | null)?.candidateDir;
  if (!dir || !existsSync(join(dir, 'data'))) throw new Error('upgrade không trả candidateDir');
  const ref = await w.objects.putSnapshot({ data: readDataDir(join(dir, 'data')) });
  await w.db.query(`UPDATE upgrade_candidates SET status = 'bo' WHERE game_id = $1 AND status = 'cho'`, [j.game_id]);
  await w.db.query(
    `INSERT INTO upgrade_candidates (job_id, game_id, base_version, candidate_ref, report, status)
     VALUES ($1, $2, $3, $4, $5::jsonb, 'cho')`,
    [j.id, j.game_id, j.params.baseVersion ?? j.data_version, ref, JSON.stringify(report)],
  );
}
