// T-0034: gom công thức cây; sinh cây thật bằng Blender + Sapling (bỏ qua khi máy không có Blender).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { collectRecipes, run, StepDataError } from './index.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'gs-trees-'));
  dirs.push(d);
  return d;
};
const hasBlender = spawnSync(process.env['GS_BLENDER'] ?? 'blender', ['--version'], { encoding: 'utf8' }).status === 0;

const SMALL = { id: 'tree-nho', family: 'tree', seed: 3, params: { levels: 2, leaves: 6, heightM: 5, lod0Tris: 3000 } };

describe('collectRecipes', () => {
  it('tệp game ghi đè công thức mặc định cùng id, sắp theo id; họ khác → lỗi', () => {
    const g = tmp();
    mkdirSync(join(g, 'assets/recipes'), { recursive: true });
    writeFileSync(join(g, 'assets/recipes/tree-a.json'), JSON.stringify({ ...SMALL, id: 'tree-a', seed: 9 }));
    const r = collectRecipes({
      gameDir: g,
      inputs: {
        files: ['assets/recipes/tree-a.json'],
        params: {
          recipes: [
            { ...SMALL, id: 'tree-b' },
            { ...SMALL, id: 'tree-a' },
          ],
        },
      },
    });
    expect(r.map((x) => [x.id, x.seed])).toEqual([
      ['tree-a', 9],
      ['tree-b', 3],
    ]);
    writeFileSync(join(g, 'assets/recipes/tree-x.json'), JSON.stringify({ ...SMALL, family: 'rock' }));
    expect(() => collectRecipes({ gameDir: g, inputs: { files: ['assets/recipes/tree-x.json'], params: {} } })).toThrow(
      StepDataError,
    );
  });
});

describe.skipIf(!hasBlender)('run (Blender thật)', { timeout: 120_000 }, () => {
  it('sinh lod0, lod1, leaf.png, meta; tất định theo seed; trong trần tam giác', () => {
    const once = () => {
      const out = tmp();
      run({
        gameDir: tmp(),
        inputs: { files: [], params: { recipes: [SMALL] } },
        outDir: out,
        tmpDir: join(out, '.tmp'),
      });
      return out;
    };
    const a = once();
    for (const f of ['lod0.glb', 'lod1.glb', 'leaf.png', 'impostor.png', 'meta.json'])
      expect(existsSync(join(a, 'trees/tree-nho', f)), f).toBe(true);
    const meta = JSON.parse(readFileSync(join(a, 'trees/tree-nho/meta.json'), 'utf8')) as {
      lod0Tris: number;
      lod1Tris: number;
      heightM: number;
    };
    expect(meta.heightM).toBeCloseTo(5, 3);
    expect(meta.lod0Tris).toBeLessThanOrEqual(3000 * 1.05);
    expect(meta.lod1Tris).toBeLessThan(meta.lod0Tris);
    // T-0040: lá phải là vật liệu có texture + alphaMode MASK (trước đây giữ ô "Sapling Leaf" màu đặc).
    const glb = readFileSync(join(a, 'trees/tree-nho/lod0.glb'));
    const gltf = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8')) as {
      materials: { name: string; alphaMode?: string; pbrMetallicRoughness?: { baseColorTexture?: unknown } }[];
    };
    const leaf = gltf.materials.find((m) => m.name === 'leaf');
    expect(leaf?.alphaMode).toBe('MASK');
    expect(leaf?.pbrMetallicRoughness?.baseColorTexture).toBeDefined();
    expect(gltf.materials.map((m) => m.name)).not.toContain('Sapling Leaf');
    const b = once();
    expect(
      readFileSync(join(b, 'trees/tree-nho/lod0.glb')).equals(readFileSync(join(a, 'trees/tree-nho/lod0.glb'))),
    ).toBe(true);
    expect(JSON.parse(readFileSync(join(a, 'trees.json'), 'utf8'))).toMatchObject({
      schema: 'trees/1',
      trees: [{ id: 'tree-nho' }],
    });
  });
});
