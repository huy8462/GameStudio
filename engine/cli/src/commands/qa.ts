// T-0038: lệnh `engine qa --visual [--game] [--player] [--tier] [--accept-baseline <id,…|all> --reason <lý do> --by <người>]
// [--json]` (FR-QA-05, 09; QT-04-05; MOD-QA-01, 02). Chụp góc chuẩn qua bản build Unity player với gói packager mới nhất
// của game, so baseline (games/<id>/qa/baseline). Thoát 0 đạt/góc mới, 2 khác baseline, 3 chưa build, 4 sai tham số.
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { runVisual } from '@gamestudio/qa';
import type { Command } from 'commander';

import { systemClock } from '../clock.js';
import { EXIT } from '../exit-codes.js';
import { readCacheIndex } from '../orchestrator/cache-index.js';
import { StepCache } from '../orchestrator/cache.js';
import { printHuman, printJson } from '../output.js';
import { findVersionsFile } from './doctor.js';
import { runBotCommand, type BotOpts } from './qa-bot.js';

interface Opts {
  game?: string;
  player?: string;
  tier?: string;
  visual?: boolean;
  acceptBaseline?: string;
  reason?: string;
  by?: string;
  json?: boolean;
}

/** Đầu ra packager mới nhất của game (cache/index.json). */
export function latestPackDir(gameDir: string): string | undefined {
  const buildDir = join(gameDir, 'build');
  // Mới nhất theo thời điểm ghi (index sắp theo khoá bước/zone/tier, không theo thời gian: T-0047 lấy nhầm gói cũ có tier).
  const e = readCacheIndex(buildDir)
    .filter((x) => x.step === 'packager')
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))[0];
  return e ? new StepCache(join(buildDir, 'cache')).outDir('packager', e.inputHash) : undefined;
}

export function registerQa(program: Command, setExit: (code: number) => void): void {
  program
    .command('qa')
    .description('Kiểm tra chất lượng: --visual chụp góc chuẩn qua Unity player và so baseline (visual regression).')
    .option('--game <dir>', 'thư mục game (mặc định thư mục hiện tại)')
    .option('--player <dir>', 'bản build Unity player (mặc định engine/unity/Build/player)')
    .option('--tier <tier>', 'tier khi chụp (mặc định vua)')
    .option('--visual', 'visual regression')
    .option('--accept-baseline <ids>', 'ghi ảnh hiện tại làm baseline cho các góc (id cách nhau dấu phẩy, hoặc all)')
    .option('--reason <text>', 'lý do đổi baseline (bắt buộc với --accept-baseline)')
    .option('--by <name>', 'người xác nhận baseline (mặc định "claude")')
    .option('--json', 'in một dòng qa-visual/1 (qa-bot/1 với --bot)')
    .option('--bot', 'T-0060: bot playtest (FR-QA-08)')
    .option('--seed <n>', 'seed bot (mặc định 1)')
    .option('--duration <s>', 'thời lượng bot, giây thời gian game (mặc định 600)')
    .option('--repeat <k>', 'số lần chạy cùng seed để so (mặc định 2)')
    .option('--goals <x,z;…>', 'kịch bản mục tiêu của bot')
    .action(async (opts: Opts & BotOpts & { bot?: boolean }) => {
      const cwd = process.cwd();
      const v = findVersionsFile(cwd);
      const root = v === undefined ? cwd : dirname(dirname(v));
      const gameDir = resolve(cwd, opts.game ?? '.');
      if (opts.bot === true) {
        const packDir0 = latestPackDir(gameDir);
        const playerDir0 = resolve(cwd, opts.player ?? join(root, 'engine/unity/Build/player'));
        if (!packDir0 || !existsSync(join(playerDir0, 'index.html'))) {
          printHuman('Chưa có gói packager hoặc bản build player: chạy engine build và build Unity trước.');
          setExit(EXIT.NEEDS_CONFIRM);
          return;
        }
        const r = await runBotCommand(opts, playerDir0, packDir0, gameDir);
        if (opts.json === true) printJson(r);
        else printHuman(`Bot seed ${r.seed}, ${r.durationS} s × ${r.runs.length}: ${r.result} ${r.reasons.join('; ')}`);
        setExit(r.result === 'fail' ? EXIT.FAIL : EXIT.OK);
        return;
      }
      if (opts.visual !== true) {
        printHuman('Cần --visual hoặc --bot.');
        setExit(EXIT.DATA);
        return;
      }
      if (opts.acceptBaseline !== undefined && !(opts.reason ?? '').trim()) {
        printHuman('--accept-baseline cần --reason (FR-QA-09).');
        setExit(EXIT.DATA);
        return;
      }
      const packDir = latestPackDir(gameDir);
      const playerDir = resolve(cwd, opts.player ?? join(root, 'engine/unity/Build/player'));
      if (!packDir || !existsSync(join(packDir, 'manifest.json')) || !existsSync(join(playerDir, 'index.html'))) {
        printHuman('Chưa có gói packager hoặc bản build player: chạy engine build và build Unity trước.');
        setExit(EXIT.NEEDS_CONFIRM);
        return;
      }
      const ids =
        opts.acceptBaseline === undefined
          ? undefined
          : opts.acceptBaseline === 'all'
            ? ('all' as const)
            : opts.acceptBaseline.split(',');
      const report = await runVisual({
        gameDir,
        playerDir,
        packDir,
        outDir: join(gameDir, 'build/qa/visual'),
        ...(opts.tier ? { tier: opts.tier } : {}),
        ...(ids
          ? {
              accept: {
                ids,
                by: opts.by ?? 'claude',
                reason: opts.reason ?? '',
                at: new Date(systemClock.now()).toISOString(),
              },
            }
          : {}),
      });
      if (opts.json === true) printJson(report);
      else {
        for (const x of report.views)
          printHuman(
            `${x.id}: ${x.status}${x.ssim !== undefined ? ` SSIM ${x.ssim} khác ${(100 * (x.diffRatio ?? 0)).toFixed(2)} %` : ''}`,
          );
        printHuman(`Kết quả: ${report.result}; khác nhất: ${report.worst.join(', ') || '—'}`);
      }
      setExit(report.result === 'fail' ? EXIT.FAIL : EXIT.OK);
    });
}
