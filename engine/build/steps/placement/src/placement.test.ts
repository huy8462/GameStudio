// T-0045: bước placement (FR-WLD-25 luật: mật độ/số lượng, khoảng cách, dốc, tránh nước; FR-WLD-26 đặt tay chiếm chỗ;
// FR-WLD-27 tất định theo seed; AC-03-04 asset thiếu provenance → bước lỗi chỉ rõ asset).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runRecipe } from '@gamestudio/asset-forge';
import { afterEach, describe, expect, it } from 'vitest';

import { Occupancy } from './occupancy.js';
import { run, type PlacedOut, type PlacementCtx } from './index.js';

const dirs: string[] = [];
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'gs-place-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Heightfield 129 × 129 ô 1 m từ (0, 0): phẳng, riêng dải x > 100 dốc 45°. */
function erode(dir: string): string {
  const out = join(dir, 'erode');
  mkdirSync(join(out, 'hf'), { recursive: true });
  const n = 129;
  const h = new Float32Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) h[r * n + c] = c > 100 ? c - 100 : 0;
  writeFileSync(join(out, 'hf/height.r32'), Buffer.from(h.buffer));
  writeFileSync(
    join(out, 'hf/height.meta.json'),
    JSON.stringify({ width: n, height: n, cellM: 1, originLocal: [0, 0], minH: 0, maxH: 28, crs: 'local' }),
  );
  return out;
}

async function game(): Promise<string> {
  const g = tmp();
  const o = { assetsDir: join(g, 'assets'), by: 'claude', nowIso: '2026-11-30T00:00:00.000Z' };
  const a = await runRecipe(
    { id: 'prop-chum-a', family: 'primitive', generatorVersion: '^1', seed: 1, params: { type: 'chum' } },
    o,
  );
  const b = await runRecipe({ id: 'nha-mot-gian-a', family: 'nha', generatorVersion: '^1', seed: 2, params: {} }, o);
  expect(a.ok && b.ok).toBe(true);
  return g;
}

const ZONE: [number, number][] = [
  [0, 0],
  [128, 0],
  [128, 128],
  [0, 128],
];
function ctx(g: string, out: string, data: Record<string, unknown>): PlacementCtx {
  return {
    zone: 'z1',
    seed: 42,
    gameDir: g,
    inputs: { data: { '/world.json/zones/[id=z1]': [{ id: 'z1', polygon: ZONE }], ...data }, files: [], params: {} },
    upstream: { 'terrain.erode': { outDir: erode(out) } },
    outDir: out,
  };
}

const RULES = [
  {
    id: 'chum-san',
    ref: 'asset:prop-chum-a@1',
    region: [
      [10, 10],
      [120, 10],
      [120, 120],
      [10, 120],
    ],
    count: [60, 60],
    minSpacing: 2,
    maxSlope: 20,
    seed: 5,
  },
];
const MANUAL = [{ id: 'nha-1', assetId: 'asset:nha-mot-gian-a@1', position: [50, 0, 50], rotation: [90, 0, 0] }];

describe('placement', { timeout: 120_000 }, () => {
  it('luật + đặt tay: đủ số lượng, không trên dốc > 20°, không đè nhà; tất định; chép glb', async () => {
    const g = await game();
    const a = tmp();
    const r = run(ctx(g, a, { '/world.json/placementRules': RULES, '/world.json/placedObjects': MANUAL }));
    const doc = JSON.parse(readFileSync(join(a, 'placement/placement.json'), 'utf8')) as {
      objects: PlacedOut[];
      assets: Record<string, { lod0: string }>;
    };
    expect(r.metrics).toMatchObject({ manual: 1, assets: 2 });
    const chum = doc.objects.filter((o) => o.rule === 'chum-san');
    expect(chum).toHaveLength(60);
    for (const o of chum) {
      expect(o.x).toBeLessThanOrEqual(101); // dải x > 100 dốc 45°
      expect(Math.hypot(o.x - 50, o.z - 50)).toBeGreaterThan(2); // ngoài bán kính chiếm chỗ của nhà
    }
    for (let i = 0; i < chum.length; i++)
      for (let j = i + 1; j < chum.length; j++)
        expect(
          Math.hypot(
            (chum[i] as PlacedOut).x - (chum[j] as PlacedOut).x,
            (chum[i] as PlacedOut).z - (chum[j] as PlacedOut).z,
          ),
        ).toBeGreaterThanOrEqual(1.99);
    expect(doc.objects.find((o) => o.source === 'manual')).toMatchObject({ asset: 'nha-mot-gian-a@1', x: 50, z: 50 });
    expect(readFileSync(join(a, 'placement', doc.assets['prop-chum-a@1']?.lod0 ?? '')).length).toBeGreaterThan(100);
    const b = tmp();
    run(ctx(g, b, { '/world.json/placementRules': RULES, '/world.json/placedObjects': MANUAL }));
    expect(readFileSync(join(b, 'placement/placement.json'), 'utf8')).toBe(
      readFileSync(join(a, 'placement/placement.json'), 'utf8'),
    );
  });

  it('AC-03-04: bỏ provenance của asset đang dùng → bước lỗi, chỉ rõ asset', async () => {
    const g = await game();
    rmSync(join(g, 'assets/provenance/prop-chum-a@1.json'));
    expect(() => run(ctx(g, tmp(), { '/world.json/placementRules': RULES }))).toThrow(
      /prop-chum-a@1 \(thiếu tệp provenance\)/,
    );
  });

  it('lưới chiếm chỗ: hình tròn và đa giác', () => {
    const o = new Occupancy(0.5);
    o.markCircle(0, 0, 1);
    expect(o.blocked(1.2, 0, 0.3)).toBe(true);
    expect(o.blocked(3, 0, 0.3)).toBe(false);
    o.markPolygon([
      [10, 10],
      [12, 10],
      [12, 12],
      [10, 12],
    ]);
    expect(o.blocked(11.1, 11.1, 0.3)).toBe(true);
  });
});
