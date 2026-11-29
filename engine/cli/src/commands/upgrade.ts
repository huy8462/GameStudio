// T-0039: lệnh `engine upgrade [--game] [--to <phiên bản>] [--accept-diff] [--no-apply] [--player <dir>] [--json]`
// (FR-CLI-10, IF-CLI-04, PSC-CLI-06). Thoát 0 xong, 2 QA khác baseline, 3 đang nâng cấp, 4 migrate/build lỗi.
import { dirname, join, resolve } from 'node:path';

import type { Command } from 'commander';

import { systemClock } from '../clock.js';
import { ENGINE_VERSION } from '../engine-version.js';
import { printHuman, printJson } from '../output.js';
import { runUpgrade } from '../upgrade/run.js';
import { findVersionsFile } from './doctor.js';

interface Opts {
  game?: string;
  to?: string;
  acceptDiff?: boolean;
  apply?: boolean;
  player?: string;
  json?: boolean;
}

export function registerUpgrade(program: Command, setExit: (code: number) => void): void {
  program
    .command('upgrade')
    .description(
      'Nâng game lên engineVersion/schemaVersion mới trên bản sao: migrate, build lại, visual diff, rồi mới thay dữ liệu.',
    )
    .option('--game <dir>', 'thư mục game (mặc định thư mục hiện tại)')
    .option('--to <version>', `engineVersion đích (mặc định ${ENGINE_VERSION})`)
    .option('--accept-diff', 'chấp nhận khác biệt hình so baseline')
    .option('--no-apply', 'chỉ để lại bản ứng viên, không thay dữ liệu')
    .option('--player <dir>', 'bản build Unity player cho visual diff (mặc định engine/unity/Build/player)')
    .option('--json', 'in một dòng báo cáo upgrade')
    .action(async (opts: Opts) => {
      const cwd = process.cwd();
      const v = findVersionsFile(cwd);
      const root = v === undefined ? cwd : dirname(dirname(v));
      const r = await runUpgrade({
        gameDir: resolve(cwd, opts.game ?? '.'),
        stepsDir: join(root, 'engine', 'build', 'steps'),
        clock: systemClock,
        engineVersion: ENGINE_VERSION,
        ...(opts.to ? { to: opts.to } : {}),
        ...(opts.acceptDiff ? { acceptDiff: true } : {}),
        ...(opts.apply === false ? { noApply: true } : {}),
        playerDir: resolve(cwd, opts.player ?? join(root, 'engine/unity/Build/player')),
      });
      if (opts.json === true) printJson(r.report);
      else if (r.report.error) printHuman(r.report.error.message);
      else
        printHuman(
          r.report.applied
            ? `Đã nâng lên ${r.report.to.engineVersion} (schema ${r.report.to.schemaVersion}); bản cũ ở ${r.report.backupDir ?? ''}.`
            : `Ứng viên ở ${r.report.candidateDir ?? ''}; chưa thay dữ liệu.`,
        );
      setExit(r.exit);
    });
}
