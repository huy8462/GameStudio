// T-0064: họ `khoi` (voxel) — chỉ phát mặt lộ, tất định theo seed, các kiểu dựng được và nằm trong trần prop-vua.
import { Pcg32 } from '@gamestudio/rng';
import { describe, expect, it } from 'vitest';

import { bounds, MeshBuilder, triCount } from './mesh.js';
import { buildVoxel, emitGrid, VoxelGrid } from './voxel.js';

describe('voxel khoi', () => {
  it('hai ô kề nhau: bỏ hai mặt chung (10 mặt, 20 tam giác)', () => {
    const g = new VoxelGrid();
    g.set(0, 0, 0, 'go');
    g.set(1, 0, 0, 'go');
    const mb = new MeshBuilder();
    emitGrid(mb, g, 1);
    expect(triCount(mb)).toBe(20);
    const b = bounds(mb);
    expect(b.min).toEqual([-1, 0, -0.5]);
    expect(b.max).toEqual([1, 1, 0.5]);
  });

  it('tất định và trong trần tam giác', () => {
    for (const p of [
      { kieu: 'cay', than: 5, tan: 2 },
      { kieu: 'da', banKinh: 2, cao: 2 },
      { kieu: 'quang', banKinh: 2, cao: 2, tiLe: 0.3 },
      { kieu: 'bui', banKinh: 1, cao: 2, tiLe: 0.25 },
      {
        kieu: 'tu-do',
        hop: [
          [0, 0, 0, 3, 1, 2, 'go'],
          [0, 1, 0, 1, 2, 1, 'da'],
        ],
      },
    ]) {
      const a = buildVoxel(p, new Pcg32(7));
      const b = buildVoxel(p, new Pcg32(7));
      expect(JSON.stringify([...a.parts.values()])).toBe(JSON.stringify([...b.parts.values()]));
      expect(triCount(a)).toBeGreaterThan(0);
      expect(triCount(a)).toBeLessThan(8000);
    }
  });
});
