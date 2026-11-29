// T-0033: lưới nước và độ sâu (PSC-WLD-09), giải PNG mask.
import { deflateSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { decodeGrayPng } from './index.js';
import { buildWater, depthBytes, pointInPolygon } from './grid.js';

const grid = { x0: 0, z0: 0, cellM: 4, width: 5, height: 5 }; // 16 × 16 m
const bowl = (x: number, z: number): number => Math.hypot(x - 8, z - 8) * 0.5; // đáy 0 ở tâm, mép ~5,7 m

describe('buildWater', () => {
  it('ô trong đa giác và có đáy dưới mặt nước; độ sâu = level − H', () => {
    const r = buildWater(
      [
        {
          id: 'ho',
          kind: 'ho',
          level: 2,
          polygon: [
            [0, 0],
            [16, 0],
            [16, 16],
            [0, 16],
          ],
        },
      ],
      grid,
      bowl,
      () => false,
    );
    expect(r.cells).toBeGreaterThan(0);
    expect(r.cells).toBeLessThan(16);
    expect(r.depth[2 * 5 + 2]).toBeCloseTo(2, 5); // tâm (8, 8)
    expect(r.depth[0]).toBe(0); // góc cao hơn mặt nước
    expect(r.positions.length / 3).toBe(r.cells * 4);
    for (let i = 1; i < r.positions.length; i += 3) expect(r.positions[i]).toBe(2);
    expect(r.bodies[0]).toMatchObject({ id: 'ho', cells: r.cells, maxDepth: 2 });
    expect(Array.from(depthBytes(Float32Array.from([0, 1.23, 40])))).toEqual([0, 12, 255]);
  });

  it('vùng maskRef dùng mask; vùng ngoài zone không có ô; tam giác mặt +Y', () => {
    const r = buildWater(
      [{ id: 'm', kind: 'ao', level: 1, maskRef: 'mask-water' }],
      grid,
      () => 0,
      (x) => x < 6,
    );
    expect(r.cells).toBe(4); // một cột ô (tâm x = 2) × 4 hàng
    const a = r.indices[0] ?? 0;
    const b = r.indices[1] ?? 0;
    const c = r.indices[2] ?? 0;
    const v = (i: number) => [r.positions[i * 3] ?? 0, r.positions[i * 3 + 1] ?? 0, r.positions[i * 3 + 2] ?? 0];
    const [ax, , az] = v(a);
    const [bx, , bz] = v(b);
    const [cx, , cz] = v(c);
    const e1x = (bx ?? 0) - (ax ?? 0);
    const e1z = (bz ?? 0) - (az ?? 0);
    const e2x = (cx ?? 0) - (ax ?? 0);
    const e2z = (cz ?? 0) - (az ?? 0);
    expect(e1z * e2x - e1x * e2z).toBeGreaterThan(0); // thành phần y của e1 × e2 > 0: mặt quay lên
    expect(
      buildWater(
        [
          {
            id: 'x',
            kind: 'ho',
            level: 5,
            polygon: [
              [100, 100],
              [110, 100],
              [110, 110],
            ],
          },
        ],
        grid,
        () => 0,
        () => false,
      ).cells,
    ).toBe(0);
    expect(
      pointInPolygon(1, 1, [
        [0, 0],
        [2, 0],
        [2, 2],
        [0, 2],
      ]),
    ).toBe(true);
  });
});

describe('decodeGrayPng', () => {
  it('đọc PNG xám bộ lọc None', () => {
    const w = 3;
    const h = 2;
    const raw = Buffer.from([0, 1, 2, 3, 0, 4, 5, 6]);
    const chunk = (kind: string, body: Buffer) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(body.length);
      return Buffer.concat([len, Buffer.from(kind, 'ascii'), body, Buffer.alloc(4)]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8;
    const png = Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]);
    expect(decodeGrayPng(png)).toEqual({ w, h, px: Uint8Array.from([1, 2, 3, 4, 5, 6]) });
  });
});
