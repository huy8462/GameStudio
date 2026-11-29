// T-0032: lệnh `engine impact` (FR-INT-19, PSC-GEN-03) và `engine publish` (FR-CLI-05, 12; PSC-CLI-03, 08).
// --json in một dòng; mã thoát SRS-04 §7.2.
import { dirname, join, resolve } from 'node:path';

import type { Command } from 'commander';

import { systemClock } from '../clock.js';
import { runImpact } from '../data-version/run-impact.js';
import { runPublish } from '../data-version/run-publish.js';
import { EXIT } from '../exit-codes.js';
import { printHuman, printJson } from '../output.js';
import { findVersionsFile } from './doctor.js';

interface Opts {
  game?: string;
  steps?: string;
  json?: boolean;
  dev?: boolean;
}

function stepsDir(cwd: string, opts: Opts): string {
  if (opts.steps !== undefined) return resolve(cwd, opts.steps);
  const v = findVersionsFile(cwd);
  return join(v === undefined ? cwd : dirname(dirname(v)), 'engine', 'build', 'steps');
}

export function registerImpact(program: Command, setExit: (code: number) => void): void {
  program
    .command('impact')
    .description('Liệt kê bước build và zone bị ảnh hưởng bởi thay đổi dữ liệu so với bản đã build gần nhất (chỉ đọc).')
    .option('--game <dir>', 'thư mục game (mặc định thư mục hiện tại)')
    .option('--steps <dir>', 'thư mục step.json (mặc định engine/build/steps)')
    .option('--json', 'in một dòng impact/1 ra stdout')
    .action((opts: Opts) => {
      const cwd = process.cwd();
      const r = runImpact({ gameDir: resolve(cwd, opts.game ?? '.'), stepsDir: stepsDir(cwd, opts) });
      if (!r.ok) {
        printHuman(`Không đọc được game: ${r.message}`);
        setExit(EXIT.DATA);
        return;
      }
      const x = r.report;
      if (opts.json === true) printJson(x);
      else if (x.changed.length === 0) printHuman(`Dữ liệu v${x.dataVersion} không đổi so với bản đã build.`);
      else {
        printHuman(`Dữ liệu đổi ${x.changed.length} chỗ → v${x.nextVersion} (đã build v${x.dataVersion}).`);
        printHuman(
          x.runtimeOnly
            ? 'Chỉ runtime: không cần build lại.'
            : `Build lại: ${x.buildSteps.join(', ')}${x.zones.length ? ` · zone ${x.zones.join(', ')}` : ''} · ~${x.estimateMinutes} phút`,
        );
      }
      setExit(EXIT.OK);
    });
}

export function registerPublish(program: Command, setExit: (code: number) => void): void {
  program
    .command('publish')
    .description(
      'Xuất bản bản mới vào publish/<n+1>/ (không ghi đè bản cũ), publish.json có thay đổi so với bản trước.',
    )
    .option('--game <dir>', 'thư mục game (mặc định thư mục hiện tại)')
    .option('--steps <dir>', 'thư mục step.json (mặc định engine/build/steps)')
    .option('--dev', 'đánh dấu bản dev (FR-CLI-07)')
    .option('--json', 'in một dòng kết quả ra stdout')
    .action((opts: Opts) => {
      const cwd = process.cwd();
      const r = runPublish({
        gameDir: resolve(cwd, opts.game ?? '.'),
        stepsDir: stepsDir(cwd, opts),
        clock: systemClock,
        ...(opts.dev === true ? { dev: true } : {}),
      });
      if (opts.json === true)
        printJson({ exit: r.exit, message: r.message, ...(r.publish ? { publish: r.publish } : {}) });
      else printHuman(r.message);
      setExit(r.exit);
    });
}
