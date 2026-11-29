// T-0039 (MOD-CLI-08 upgrade/{workspace,run,apply}; PSC-CLI-06 ALG-CLI-06; SEQ-CLI-02; DTO-CLI-07; ERR-CLI-02; FR-CLI-10;
// CFG-CLI-02 giữ 5 data.bak-*). engine upgrade: khoá .upgrade.lock → sao data/, brief/, qa/, assets/ vào .upgrade/<ts>/ →
// chạy chuỗi migrate schemaVersion → đích, đặt engineVersion đích → kiểm schema → build bản sao (cache chung, theo nội dung)
// → visual diff với baseline (khi có player + baseline) → Fail và không --accept-diff: xoá bản sao (thoát 2); --no-apply: để
// lại ứng viên; còn lại: data → data.bak-<ts>, bản sao → data. Lỗi migrate/kiểm/build: xoá bản sao, thoát 4.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { runVisual, type VisualReport } from '@gamestudio/qa';
import { validateFiles } from '@gamestudio/schema';

import { runBuildCommand } from '../build-cmd/run.js';
import { latestPackDir } from '../commands/qa.js';
import { EXIT } from '../exit-codes.js';
import { loadGameData } from '../orchestrator/game-data.js';
import type { Clock } from '../orchestrator/types.js';

/** SCH-RTM-02: bước migrate n → n+1 trên toàn bộ dữ liệu {tệp: JSON}. Hiện chỉ có schemaVersion 1 nên chuỗi rỗng. */
export interface Migration {
  from: number;
  to: number;
  apply: (data: Record<string, unknown>) => Record<string, unknown>;
}
export const MIGRATIONS: readonly Migration[] = [];
export const KEEP_BACKUPS = 5;

export interface UpgradeReport {
  kind: 'upgrade';
  from: { engineVersion: string; schemaVersion: number };
  to: { engineVersion: string; schemaVersion: number };
  migrated: string[];
  rebuilt: string[];
  qa: { result: 'pass' | 'warn' | 'fail' | 'skip'; visualDiff: { view: string; diffPct: number }[] };
  applied: boolean;
  candidateDir?: string;
  backupDir?: string;
  error?: { step: string; message: string };
}

export function migrateChain(
  data: Record<string, unknown>,
  from: number,
  to: number,
  list: readonly Migration[] = MIGRATIONS,
) {
  let cur = data;
  const done: string[] = [];
  for (let v = from; v < to; v++) {
    const m = list.find((x) => x.from === v);
    if (!m) throw new Error(`không có migrate ${v} → ${v + 1}`);
    cur = m.apply(cur);
    done.push(`${m.from}→${m.to}`);
  }
  return { data: cur, done };
}

const stamp = (ms: number): string => new Date(ms).toISOString().replace(/[:.]/g, '-');

export async function runUpgrade(o: {
  gameDir: string;
  stepsDir: string;
  clock: Clock;
  engineVersion: string;
  to?: string;
  toSchema?: number;
  acceptDiff?: boolean;
  noApply?: boolean;
  playerDir?: string;
  migrations?: readonly Migration[];
}): Promise<{ exit: number; report: UpgradeReport }> {
  const lock = join(o.gameDir, '.upgrade.lock');
  const game = JSON.parse(readFileSync(join(o.gameDir, 'data/game.json'), 'utf8')) as {
    engineVersion: string;
    schemaVersion: number;
  };
  const list = o.migrations ?? MIGRATIONS;
  const toSchema = o.toSchema ?? Math.max(game.schemaVersion, ...list.map((m) => m.to));
  const report: UpgradeReport = {
    kind: 'upgrade',
    from: { engineVersion: game.engineVersion, schemaVersion: game.schemaVersion },
    to: { engineVersion: o.to ?? o.engineVersion, schemaVersion: toSchema },
    migrated: [],
    rebuilt: [],
    qa: { result: 'skip', visualDiff: [] },
    applied: false,
  };
  if (existsSync(lock))
    return {
      exit: EXIT.NEEDS_CONFIRM,
      report: { ...report, error: { step: 'lock', message: 'đang nâng cấp (GAME_BUSY)' } },
    };
  const ts = stamp(o.clock.now());
  const ws = join(o.gameDir, '.upgrade', ts);
  writeFileSync(lock, ts);
  const fail = (step: string, message: string, exit: number) => {
    rmSync(ws, { recursive: true, force: true });
    return {
      exit,
      report: {
        ...report,
        error: { step, message: `Nâng cấp chưa thành công ở bước ${step}; game giữ nguyên bản cũ. ${message}` },
      },
    };
  };
  try {
    mkdirSync(ws, { recursive: true });
    for (const d of ['data', 'brief', 'qa', 'assets'])
      if (existsSync(join(o.gameDir, d))) cpSync(join(o.gameDir, d), join(ws, d), { recursive: true });

    let data: Record<string, unknown>;
    try {
      const m = migrateChain(loadGameData(ws), game.schemaVersion, toSchema, list);
      data = m.data;
      report.migrated = m.done;
      const g = data['game.json'] as Record<string, unknown>;
      data['game.json'] = { ...g, engineVersion: report.to.engineVersion, schemaVersion: toSchema };
      for (const [f, v] of Object.entries(data)) writeFileSync(join(ws, 'data', f), `${JSON.stringify(v, null, 2)}\n`);
      const errs = Object.values(
        validateFiles(Object.fromEntries(Object.entries(data).map(([k, v]) => [`data/${k}`, v]))),
      ).flat();
      if (errs.length > 0) return fail('migrate', `${errs.length} lỗi schema sau migrate`, EXIT.DATA);
    } catch (e) {
      return fail('migrate', (e as Error).message, EXIT.DATA);
    }

    const b = await runBuildCommand({
      gameDir: ws,
      buildDir: join(o.gameDir, 'build'), // cache theo nội dung dùng chung: bước không đổi lấy lại
      stepsDir: o.stepsDir,
      clock: o.clock,
      host: 'upgrade',
      engineVersion: o.engineVersion,
      tool: { name: '@gamestudio/cli', version: o.engineVersion },
      recordVersion: false,
    });
    report.rebuilt = b.outcome.steps
      .filter((s) => s.status === 'ran')
      .map((s) => `${s.step}${s.zone ? `@${s.zone}` : ''}`);
    if (b.exit !== EXIT.OK) return fail('build', b.report.warnings.join('; ') || `thoát ${b.exit}`, EXIT.DATA);

    const pack = latestPackDir(o.gameDir);
    const hasBaseline = existsSync(join(ws, 'qa/baseline/baseline.json'));
    if (o.playerDir && pack && hasBaseline && existsSync(join(o.playerDir, 'index.html'))) {
      const v: VisualReport = await runVisual({
        gameDir: ws,
        playerDir: o.playerDir,
        packDir: pack,
        outDir: join(ws, 'build-qa'),
      });
      report.qa = {
        result: v.result,
        visualDiff: v.views.map((x) => ({ view: x.id, diffPct: Math.round((x.diffRatio ?? 0) * 10000) / 100 })),
      };
      if (v.result === 'fail' && !o.acceptDiff)
        return fail('qa', 'ảnh khác baseline (dùng --accept-diff nếu chấp nhận)', EXIT.FAIL);
    }

    if (o.noApply) return { exit: EXIT.OK, report: { ...report, candidateDir: ws } };
    const bak = join(o.gameDir, `data.bak-${ts}`);
    renameSync(join(o.gameDir, 'data'), bak);
    try {
      renameSync(join(ws, 'data'), join(o.gameDir, 'data'));
    } catch (e) {
      renameSync(bak, join(o.gameDir, 'data')); // đảo lại
      throw e;
    }
    const baks = readdirSync(o.gameDir)
      .filter((n) => n.startsWith('data.bak-'))
      .sort();
    for (const old of baks.slice(0, Math.max(0, baks.length - KEEP_BACKUPS)))
      rmSync(join(o.gameDir, old), { recursive: true, force: true });
    rmSync(ws, { recursive: true, force: true });
    return { exit: EXIT.OK, report: { ...report, applied: true, backupDir: `data.bak-${ts}` } };
  } finally {
    rmSync(lock, { force: true });
    if (existsSync(join(o.gameDir, '.upgrade')) && readdirSync(join(o.gameDir, '.upgrade')).length === 0)
      rmSync(join(o.gameDir, '.upgrade'), { recursive: true, force: true });
  }
}
