// T-0044 (MOD-AST-18, EP-AST-03; PSC-AST-06, 14; FR-AST-31…35): `engine asset turntable --id <id>[@v]… [--player]`,
// `engine asset submit --id`, `engine asset review (--id <ref> | --recipe <recipes/x.json>) --decision approve|reject
// [--reason-code] [--reason] --by <người>`. Turntable ghi assets/turntable/<id>@<v>/{0,90,180,270}.png vào bản ghi;
// nhiều id thì thêm lưới ảnh 0° (grid.png) cho duyệt lô.
import { join, relative, resolve } from 'node:path';
import { writeFileSync } from 'node:fs';

import { readRegistry, review, reviewBatch, submit, writeRegistry, type ReasonCode } from '@gamestudio/asset-import';
import { captureTurntables, contactSheet } from '@gamestudio/qa';
import type { Command } from 'commander';

import { systemClock } from '../clock.js';
import { EXIT } from '../exit-codes.js';
import { printHuman, printJson } from '../output.js';

const out = (json: boolean | undefined, v: unknown, human: string): void => (json ? printJson(v) : printHuman(human));

export function registerAssetReview(asset: Command, setExit: (code: number) => void, root: () => string): void {
  asset
    .command('turntable')
    .description('Chụp turntable 4 góc qua Unity player (?turntable=) cho một hoặc nhiều asset.')
    .requiredOption('--id <refs>', 'id[@v], cách nhau dấu phẩy')
    .option('--player <dir>', 'bản build Unity player (mặc định engine/unity/Build/player)')
    .option('--game <dir>', 'thư mục game')
    .option('--json', 'in một dòng kết quả')
    .action(async (o: { id: string; player?: string; game?: string; json?: boolean }) => {
      const cwd = process.cwd();
      const assetsDir = join(resolve(cwd, o.game ?? '.'), 'assets');
      const reg = readRegistry(assetsDir);
      const pick = o.id.split(',').map((ref) => {
        const [id, v] = ref.split('@');
        return reg
          .filter((a) => a.id === id && (v === undefined || a.version === Number(v)))
          .sort((a, b) => b.version - a.version)[0];
      });
      if (pick.some((a) => !a)) {
        out(o.json, { ok: false, message: 'có id không trong registry' }, 'Có id không trong registry.');
        setExit(EXIT.DATA);
        return;
      }
      const recs = pick as NonNullable<(typeof pick)[number]>[];
      const shots = await captureTurntables(
        resolve(cwd, o.player ?? join(root(), 'engine/unity/Build/player')),
        assetsDir,
        recs.map((a) => a.files.lod0),
        (glb) => {
          const a = recs.find((x) => x.files.lod0 === glb);
          return join(assetsDir, 'turntable', `${a?.id ?? 'x'}@${a?.version ?? 0}`);
        },
      );
      for (const a of recs) {
        const s = shots.get(a.files.lod0);
        if (s) a.files.turntable = s.files.map((f) => relative(assetsDir, f).replace(/\\/g, '/'));
      }
      writeRegistry(assetsDir, reg);
      let grid: string | undefined;
      if (recs.length > 1) {
        grid = join(assetsDir, 'turntable', 'grid.png');
        writeFileSync(
          grid,
          contactSheet(
            recs.map((a) => join(assetsDir, a.files.turntable?.[0] ?? '')),
            Math.min(5, recs.length),
          ),
        );
      }
      out(
        o.json,
        {
          ok: true,
          assets: recs.map((a) => ({
            id: a.id,
            version: a.version,
            turntable: a.files.turntable,
            stats: a.stats,
            budgetCheck: a.budgetCheck.result,
          })),
          grid,
        },
        recs
          .map((a) => `${a.id}@${a.version}: 4 ảnh, ${a.stats.lod0Tris} tam giác, ${a.budgetCheck.result}`)
          .join('\n'),
      );
      setExit(EXIT.OK);
    });

  asset
    .command('submit')
    .description('Gửi duyệt (cần turntable 4 góc, không Fail ngân sách).')
    .requiredOption('--id <ref>', 'id[@v]')
    .option('--game <dir>', 'thư mục game')
    .option('--json', 'in một dòng kết quả')
    .action((o: { id: string; game?: string; json?: boolean }) => {
      const r = submit(join(resolve(process.cwd(), o.game ?? '.'), 'assets'), o.id);
      out(o.json, r, r.ok ? `${o.id}: ChoDuyet` : `${r.code}: ${r.message}`);
      setExit(r.ok ? EXIT.OK : EXIT.DATA);
    });

  asset
    .command('review')
    .description('Ghi quyết định duyệt (highRisk cần 2 vòng; --recipe duyệt lô biến thể).')
    .option('--id <ref>', 'id[@v]')
    .option('--recipe <ref>', 'recipeRef (recipes/<id>.json) để duyệt lô')
    .requiredOption('--decision <d>', 'approve | reject')
    .option('--reason-code <c>', 'lech_phong_cach | vuot_ngan_sach | loi_hinh | khac')
    .option('--reason <text>', 'lý do')
    .requiredOption('--by <name>', 'người duyệt')
    .option('--game <dir>', 'thư mục game')
    .option('--json', 'in một dòng kết quả')
    .action(
      (o: {
        id?: string;
        recipe?: string;
        decision: string;
        reasonCode?: string;
        reason?: string;
        by: string;
        game?: string;
        json?: boolean;
      }) => {
        const assetsDir = join(resolve(process.cwd(), o.game ?? '.'), 'assets');
        if ((o.decision !== 'approve' && o.decision !== 'reject') || !o.id === !o.recipe) {
          out(
            o.json,
            { ok: false, message: 'cần đúng một trong --id/--recipe và --decision approve|reject' },
            'Tham số sai.',
          );
          setExit(EXIT.DATA);
          return;
        }
        const d = {
          decision: o.decision,
          by: o.by,
          at: new Date(systemClock.now()).toISOString(),
          ...(o.reasonCode ? { reasonCode: o.reasonCode as ReasonCode } : {}),
          ...(o.reason ? { reason: o.reason } : {}),
        } as const;
        const r = o.id ? review(assetsDir, o.id, d) : reviewBatch(assetsDir, o.recipe as string, d);
        out(
          o.json,
          r,
          r.ok ? r.records.map((a) => `${a.id}@${a.version}: ${a.status}`).join('\n') : `${r.code}: ${r.message}`,
        );
        setExit(r.ok ? EXIT.OK : EXIT.DATA);
      },
    );
}
