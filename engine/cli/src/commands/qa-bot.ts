// T-0060 (FR-QA-08, NFR-QA-02, AC-04-07; IF-CLI-02): `engine qa --bot [--seed n] [--duration s] [--repeat k] [--goals x,z;x,z]`.
// Chạy bot playtest k lần cùng seed (mặc định 2), ghi build/qa/bot.json (qa-bot/1): Fail khi kẹt, rơi, ra ngoài vùng, xuyên
// vật thể, lỗi console, hoặc hai lần chạy khác nhau.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { runBot, sameRun, type BotRun } from '@gamestudio/qa';

export interface BotOpts {
  seed?: string;
  duration?: string;
  repeat?: string;
  goals?: string;
  tier?: string;
}

export interface QaBotReport {
  schema: 'qa-bot/1';
  result: 'pass' | 'fail';
  seed: number;
  durationS: number;
  same: boolean;
  runs: BotRun[];
  reasons: string[];
}

export async function runBotCommand(
  o: BotOpts,
  playerDir: string,
  packDir: string,
  gameDir: string,
): Promise<QaBotReport> {
  const seed = Number(o.seed ?? 1);
  const durationS = Number(o.duration ?? 600);
  const repeat = Math.max(1, Math.min(5, Number(o.repeat ?? 2)));
  const goals = (o.goals ?? '')
    .split(';')
    .map((p) => p.split(',').map(Number))
    .filter((p): p is [number, number] => p.length === 2 && p.every(Number.isFinite));
  const runs: BotRun[] = [];
  for (let i = 0; i < repeat; i++)
    runs.push(await runBot(playerDir, packDir, { seed, durationS, goals, ...(o.tier ? { tier: o.tier } : {}) }));
  const first = runs[0] as BotRun;
  const same = runs.every((r) => sameRun(r.report, first.report));
  const reasons: string[] = [];
  const r = first.report;
  if (r.stuckCount > 0) reasons.push(`kẹt ${r.stuckCount} lần`);
  if (r.falls > 0) reasons.push(`rơi ${r.falls} khung`);
  if (r.outOfBounds > 0) reasons.push(`ra ngoài vùng ${r.outOfBounds} khung`);
  if (r.penetrations > 0) reasons.push(`xuyên vật thể ${r.penetrations} khung`);
  const errs = runs.flatMap((x) => x.consoleErrors);
  if (errs.length > 0) reasons.push(`lỗi console: ${errs[0]}`);
  if (!same) reasons.push('hai lần chạy cùng seed khác nhau (NFR-QA-02)');
  const report: QaBotReport = {
    schema: 'qa-bot/1',
    result: reasons.length ? 'fail' : 'pass',
    seed,
    durationS,
    same,
    runs,
    reasons,
  };
  mkdirSync(join(gameDir, 'build/qa'), { recursive: true });
  writeFileSync(join(gameDir, 'build/qa/bot.json'), `${JSON.stringify(report, null, 2)}\n`);
  return report;
}
