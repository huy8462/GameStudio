// T-0050: bước lighting.bake (FR-WLD-28 lightmap theo zone × mốc; FR-WLD-30 chỉ nướng lại mốc đổi; RGBM → KTX2).
// Cần Blender và ktx (bỏ qua khi thiếu). Heightfield phẳng 65 × 65 ô 2 m, một vật che (thùng) giữa zone.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { run, type BakeCtx } from './index.js';

const blender = process.env['GS_BLENDER'] ?? 'blender';
const ok = (cmd: string, args: string[]): boolean => spawnSync(cmd, args, { encoding: 'utf8' }).status === 0;
const hasTools = ok(blender, ['--version']) && ok(process.env['GS_KTX'] ?? 'ktx', ['--version']);
const root = mkdtempSync(join(tmpdir(), 'gs-bake-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function erode(): string {
  const out = join(root, 'erode');
  mkdirSync(join(out, 'hf'), { recursive: true });
  const n = 65;
  writeFileSync(join(out, 'hf/height.r32'), Buffer.from(new Float32Array(n * n).buffer));
  writeFileSync(
    join(out, 'hf/height.meta.json'),
    JSON.stringify({ width: n, height: n, cellM: 2, originLocal: [-64, -64], minH: 0, maxH: 0, crs: 'local' }),
  );
  return out;
}

const STOPS = [
  { id: 'sang', hour: 7, baked: true, sun: { elevation: 15, azimuth: 100 } },
  { id: 'trua', hour: 12, baked: true, sun: { elevation: 70, azimuth: 180 } },
  { id: 'dem', hour: 22, baked: false, sun: { elevation: -20, azimuth: 200 } },
];

function ctx(name: string, stops: unknown[]): BakeCtx {
  const dir = join(root, name);
  return {
    zone: 'z1',
    gameDir: root,
    inputs: {
      data: {
        '/world.json/timeOfDay': stops,
        '/world.json/zones/[id=z1]': [
          {
            id: 'z1',
            polygon: [
              [-64, -64],
              [64, -64],
              [64, 64],
              [-64, 64],
            ],
          },
        ],
      },
      params: { atlasPx: 64, samples: 4, gridStepM: 8 },
    },
    upstream: { 'terrain.erode': { outDir: erode() } },
    outDir: dir,
    tmpDir: join(dir, '.tmp'),
  };
}

describe.skipIf(!hasTools)('lighting.bake (Blender + ktx thật)', { timeout: 300_000 }, () => {
  it('mỗi mốc baked một KTX2; mốc đêm bỏ; lần 2 toàn cache; đổi một mốc chỉ nướng lại mốc đó', async () => {
    const a = await run(ctx('a', STOPS));
    expect(a.metrics).toMatchObject({ stops: 2, baked: 2 });
    const doc = JSON.parse(readFileSync(join(root, 'a/lighting/lighting.json'), 'utf8')) as {
      rect: number[];
      M: number;
      stops: { id: string; file: string }[];
    };
    expect(doc).toMatchObject({ rect: [-64, -64, 64, 64], M: 8 });
    expect(doc.stops.map((s) => s.id)).toEqual(['sang', 'trua']);
    for (const s of doc.stops) {
      const k = readFileSync(join(root, 'a/lighting', s.file));
      expect(k.subarray(1, 7).toString('latin1')).toBe('KTX 20');
    }
    const b = await run(ctx('b', STOPS));
    expect(b.metrics).toMatchObject({ baked: 0 });
    const c = await run(ctx('c', [STOPS[0], { ...STOPS[1], sun: { elevation: 60, azimuth: 170 } }, STOPS[2]]));
    expect(c.metrics).toMatchObject({ stops: 2, baked: 1 });
    expect(existsSync(join(root, 'c/lighting/lm-sang.ktx2'))).toBe(true);
  });
});
