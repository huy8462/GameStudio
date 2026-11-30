// T-0042 (MOD-AST-18, EP-AST-02; PSC-AST-05, 08): `engine asset forge --recipe <tệp> [--variants n] [--game <dir>]
// [--json]`. Sinh lô (> 1 biến thể) bị chặn khi game chưa có style bible (styleBibleVersion null): thoát 3
// BLOCKED_STYLE_BIBLE (FR-INT-22). Tham số sai / generator không khớp: thoát 4 (ERR-CLI-01).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { runRecipe, type Recipe } from '@gamestudio/asset-forge';
import type { Command } from 'commander';

import { systemClock } from '../clock.js';
import { EXIT } from '../exit-codes.js';
import { printHuman, printJson } from '../output.js';

function engineCommit(): string | undefined {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return undefined;
  }
}

export function registerAssetForge(
  asset: Command,
  setExit: (code: number) => void,
  readCaps: (g: string) => Record<string, number> | undefined,
): void {
  asset
    .command('forge')
    .description('Sinh asset từ recipe (generator theo họ: primitive, nha, da, goc-cay).')
    .requiredOption('--recipe <path>', 'recipe JSON (DTO-AST-02)')
    .option('--variants <n>', 'số biến thể theo safeRanges (mặc định recipe.variants.count hoặc 0)')
    .option('--game <dir>', 'thư mục game (mặc định thư mục hiện tại)')
    .option('--json', 'in một dòng kết quả')
    .action(async (o: { recipe: string; variants?: string; game?: string; json?: boolean }) => {
      const cwd = process.cwd();
      const gameDir = resolve(cwd, o.game ?? '.');
      const recipe = JSON.parse(readFileSync(resolve(cwd, o.recipe), 'utf8')) as Recipe;
      const n = o.variants !== undefined ? Number(o.variants) : (recipe.variants?.count ?? 0);
      const gp = join(gameDir, 'data/game.json');
      const styleBible = existsSync(gp)
        ? (JSON.parse(readFileSync(gp, 'utf8')) as { styleBibleVersion?: number | null }).styleBibleVersion
        : null;
      if (n > 1 && (styleBible === null || styleBible === undefined)) {
        const msg = 'Hãy duyệt style bible trước khi sinh hàng loạt';
        if (o.json === true) printJson({ ok: false, code: 'BLOCKED_STYLE_BIBLE', message: msg });
        else printHuman(msg);
        setExit(EXIT.NEEDS_CONFIRM);
        return;
      }
      const caps = readCaps(gameDir);
      const commit = engineCommit();
      const r = await runRecipe(
        recipe,
        {
          assetsDir: join(gameDir, 'assets'),
          by: 'claude',
          nowIso: new Date(systemClock.now()).toISOString(),
          ...(caps ? { caps } : {}),
          ...(commit ? { engineCommit: commit } : {}),
        },
        n,
      );
      if (o.json === true)
        printJson(
          r.ok
            ? {
                ok: true,
                assets: r.assets.map((a) => ({ id: a.id, version: a.version, budget: a.budgetCheck.result })),
                costUsd: 0,
              }
            : r,
        );
      else
        printHuman(
          r.ok
            ? r.assets
                .map((a) => `${a.id}@${a.version}: ${a.stats.lod0Tris} tam giác, ${a.budgetCheck.result}`)
                .join('\n')
            : `${r.code}: ${r.message}`,
        );
      setExit(r.ok ? EXIT.OK : EXIT.DATA);
    });
}
