// Bước trees (T-0034; MOD-WLD-10 tree-recipes, PSC-WLD-11, FR-WLD-21, DTO-AST-02 recipe). Bước node: export run(ctx).
// Mỗi công thức họ 'tree' (mặc định trong params, game thêm/ghi đè bằng assets/recipes/tree-*.json theo id) → gọi
// Blender headless chạy engine/build/blender/sapling/tree_gen.py → trees/<id>/{lod0,lod1}.glb, leaf.png, meta.json.
// Seed cây = deriveSeed(recipe.seed, 'tree', id). Cache: bộ điều phối băm params + tệp công thức (inputHash).
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { deriveSeed } from '@gamestudio/rng';

export interface TreesCtx {
  gameDir: string;
  inputs: { files: string[]; params: Record<string, unknown> };
  outDir: string;
  tmpDir: string;
  progress?: (pct: number, msg: string) => void;
}

export interface TreeRecipe {
  id: string;
  family: string;
  seed: number;
  params: Record<string, unknown>;
  tags?: string[];
}

export class StepDataError extends Error {
  readonly exitCode: number;
  constructor(message: string, exitCode = 4) {
    super(message);
    this.exitCode = exitCode;
  }
}

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../blender/sapling/tree_gen.py');

/** Công thức mặc định + tệp game (cùng id thì tệp game thắng), sắp theo id; chỉ họ 'tree'. */
export function collectRecipes(ctx: Pick<TreesCtx, 'gameDir' | 'inputs'>): TreeRecipe[] {
  const byId = new Map<string, TreeRecipe>();
  for (const r of (ctx.inputs.params['recipes'] ?? []) as TreeRecipe[]) byId.set(r.id, r);
  for (const rel of [...ctx.inputs.files].sort()) {
    const r = JSON.parse(readFileSync(join(ctx.gameDir, rel), 'utf8')) as TreeRecipe;
    if (typeof r.id !== 'string' || r.family !== 'tree') throw new StepDataError(`${rel}: cần id và family 'tree'`);
    byId.set(r.id, r);
  }
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

export function run(ctx: TreesCtx): { metrics: Record<string, number>; warnings: string[]; summary: string } {
  const recipes = collectRecipes(ctx);
  const blender = process.env['GS_BLENDER'] ?? 'blender';
  const index: {
    id: string;
    dir: string;
    heightM: number;
    crownRadiusM: number;
    lod0Tris: number;
    lod1Tris: number;
    tags: string[];
    impostor?: Record<string, number>;
  }[] = [];
  const warnings: string[] = [];
  recipes.forEach((r, i) => {
    ctx.progress?.(Math.round((i / Math.max(recipes.length, 1)) * 95), `cây ${r.id}`);
    const recipePath = join(ctx.tmpDir, `${r.id}.recipe.json`);
    mkdirSync(ctx.tmpDir, { recursive: true });
    writeFileSync(recipePath, JSON.stringify(r));
    const out = join(ctx.outDir, 'trees', r.id);
    const seed = deriveSeed(r.seed, 'tree', r.id);
    const p = spawnSync(
      blender,
      [
        '-b',
        '--factory-startup',
        '--python-exit-code',
        '1',
        '--python',
        SCRIPT,
        '--',
        '--recipe',
        recipePath,
        '--out',
        out,
        '--seed',
        String(seed),
      ],
      { encoding: 'utf8', timeout: 600_000, maxBuffer: 64 * 1024 * 1024 },
    );
    if (p.error) throw new StepDataError(`trees: không chạy được Blender (${p.error.message})`, 5);
    const line = (p.stdout ?? '').split(/\r?\n/).find((l) => l.startsWith('GSTREE '));
    const res = line ? (JSON.parse(line.slice(7)) as Record<string, unknown>) : undefined;
    if (!res || res['ok'] !== true)
      throw new StepDataError(
        `trees: ${r.id} lỗi: ${String(res?.['error'] ?? (p.stderr ?? '').slice(-400))}`,
        res ? 4 : 5,
      );
    const t = (k: string): number => Number(res[k] ?? 0);
    if (t('lod0Tris') > Number(r.params['lod0Tris'] ?? 8000) * 1.05)
      warnings.push(`${r.id}: LOD0 ${t('lod0Tris')} tam giác vượt trần`);
    index.push({
      id: r.id,
      dir: `trees/${r.id}`,
      heightM: t('heightM'),
      crownRadiusM: t('crownRadiusM'),
      lod0Tris: t('lod0Tris'),
      lod1Tris: t('lod1Tris'),
      tags: r.tags ?? [],
      ...(res['impostor'] ? { impostor: res['impostor'] as Record<string, number> } : {}),
    });
  });
  writeFileSync(join(ctx.outDir, 'trees.json'), `${JSON.stringify({ schema: 'trees/1', trees: index }, null, 2)}\n`);
  ctx.progress?.(100, 'xong');
  return {
    metrics: { trees: index.length, maxLod0Tris: Math.max(0, ...index.map((x) => x.lod0Tris)) },
    warnings,
    summary: `trees: ${index.length} loài cây`,
  };
}
