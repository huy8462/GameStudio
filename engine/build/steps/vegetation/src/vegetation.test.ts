// T-0035: Poisson Bridson, lọc lớp, mã GSIN (PSC-WLD-10, DTO-WLD-04, TC-WLD).
import { Pcg32 } from '@gamestudio/rng';
import { describe, expect, it } from 'vitest';

import { treeIdOf } from './index.js';
import { bridson, encodeInstances, placeLayer } from './scatter.js';

const rect = { x0: 0, z0: 0, x1: 100, z1: 100 };

describe('bridson', () => {
  it('mọi cặp điểm cách ≥ r, phủ gần kín, tất định theo seed', () => {
    const pts = bridson(rect, 5, 30, new Pcg32(1));
    let minD = Infinity;
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++) {
        const [ax, az] = pts[i] ?? [0, 0];
        const [bx, bz] = pts[j] ?? [0, 0];
        minD = Math.min(minD, Math.hypot(ax - bx, az - bz));
      }
    expect(minD).toBeGreaterThanOrEqual(5 - 1e-9);
    expect(pts.length).toBeGreaterThan(((100 * 100) / (Math.PI * 25)) * 0.6); // gần mật độ tối đa
    expect(bridson(rect, 5, 30, new Pcg32(1))).toEqual(pts);
    expect(bridson(rect, 5, 30, new Pcg32(2))).not.toEqual(pts);
  });
});

describe('placeLayer', () => {
  const q = {
    inArea: (x: number) => x < 50,
    slopeDeg: (_x: number, z: number) => (z > 80 ? 40 : 5),
    inWater: () => false,
    height: () => 3,
  };
  it('lọc vùng, dốc; mật độ theo densityPerHa; chọn loài theo trọng số', () => {
    const pts = bridson(rect, 3, 30, new Pcg32(5));
    const all = placeLayer(
      pts,
      { densityPerHa: 1e9, minSpacing: 3, maxSlope: 30, scale: [1, 1], weights: [1, 3], areaM2: 10000 },
      new Pcg32(9),
      q,
    );
    expect(all.every((i) => i.x < 50 && i.z <= 80 && i.y === 3)).toBe(true);
    const half = placeLayer(
      pts,
      { densityPerHa: 300, minSpacing: 3, maxSlope: 30, scale: [0.5, 1.5], weights: [1, 3], areaM2: 10000 },
      new Pcg32(9),
      q,
    );
    const ha = (50 * 80) / 10000;
    expect(half.length / ha).toBeGreaterThan(220);
    expect(half.length / ha).toBeLessThan(380);
    const sp1 = all.filter((i) => i.species === 1).length / all.length;
    expect(sp1).toBeGreaterThan(0.65);
    expect(sp1).toBeLessThan(0.85);
    expect(half.every((i) => i.scale >= 0.5 && i.scale <= 1.5)).toBe(true);
  });
});

describe('encodeInstances', () => {
  it('header GSIN, sắp theo chunk, chỉ mục chunk', () => {
    const list = [
      { x: 70, y: 1, z: 5, yaw: 0, scale: 1, species: 0 },
      { x: 10, y: 2, z: 70, yaw: 1, scale: 2, species: 1 },
      { x: 5, y: 3, z: 5, yaw: 0, scale: 1, species: 0 },
    ];
    const { bin, chunks } = encodeInstances(list, 64);
    expect(bin.toString('ascii', 0, 4)).toBe('GSIN');
    expect(bin.readUInt32LE(8)).toBe(3);
    expect(bin.length).toBe(16 + 3 * 32);
    expect(chunks).toEqual({ '0_0': [0, 1], '0_1': [1, 1], '1_0': [2, 1] });
    expect(bin.readFloatLE(16)).toBe(5);
    expect(bin.readFloatLE(16 + 32 + 7 * 4)).toBe(1); // species của điểm chunk 0_1
    expect(treeIdOf('asset:tree-cao@1')).toBe('tree-cao');
  });
});
