// T-0043 (MOD-AST-08 phần hữu cơ; FR-AST-09; PSC-AST-05). Mesh hữu cơ độ chi tiết vừa bằng trường khoảng cách có nhiễu:
// họ `da` (đá tảng: cầu chia 20 mặt, mỗi đỉnh đẩy theo hàm SDF elipsoid + nhiễu giá trị 3D nhiều tầng theo seed, đáy cắt
// phẳng) và họ `goc-cay` (gốc cây: tròn xoay có rễ lồi theo góc). Thay Blender metaball/sculpt (DDD) bằng mã TS thuần để
// tất định và nhanh; lệch ghi CR.
import type { Pcg32 } from '@gamestudio/rng';

import { MeshBuilder, norm, type V3 } from './mesh.js';
import { registerGenerator } from './registry.js';

/** Nhiễu giá trị 3D trên lưới nguyên, hàm băm số học theo seed (tất định, không bảng). */
function valueNoise(seed: number, x: number, y: number, z: number): number {
  const h = (i: number, j: number, k: number): number => {
    let n = (i * 374761393 + j * 668265263 + k * 2147483647 + seed * 974711) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const [xi, yi, zi] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const s = (t: number): number => t * t * (3 - 2 * t);
  const [fx, fy, fz] = [s(x - xi), s(y - yi), s(z - zi)];
  const L = (a: number, b: number, t: number): number => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number): number => h(xi + dx, yi + dy, zi + dz);
  return L(
    L(L(c(0, 0, 0), c(1, 0, 0), fx), L(c(0, 1, 0), c(1, 1, 0), fx), fy),
    L(L(c(0, 0, 1), c(1, 0, 1), fx), L(c(0, 1, 1), c(1, 1, 1), fx), fy),
    fz,
  );
}

function fbm(seed: number, p: V3, octaves: number): number {
  let a = 0.5;
  let f = 1;
  let s = 0;
  for (let o = 0; o < octaves; o++) {
    s += a * (valueNoise(seed + o * 31, p[0] * f, p[1] * f, p[2] * f) * 2 - 1);
    a *= 0.5;
    f *= 2.03;
  }
  return s;
}

/** Cầu chia từ khối 20 mặt, `sub` lần chia (20·4^sub tam giác). */
function icosphere(sub: number): { v: V3[]; f: [number, number, number][] } {
  const t = (1 + Math.sqrt(5)) / 2;
  const v: V3[] = [
    [-1, t, 0],
    [1, t, 0],
    [-1, -t, 0],
    [1, -t, 0],
    [0, -1, t],
    [0, 1, t],
    [0, -1, -t],
    [0, 1, -t],
    [t, 0, -1],
    [t, 0, 1],
    [-t, 0, -1],
    [-t, 0, 1],
  ].map((q) => norm(q as V3));
  let f: [number, number, number][] = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];
  for (let s = 0; s < sub; s++) {
    const cache = new Map<string, number>();
    const mid = (a: number, b: number): number => {
      const k = a < b ? `${a}_${b}` : `${b}_${a}`;
      let i = cache.get(k);
      if (i === undefined) {
        const [p, q] = [v[a] as V3, v[b] as V3];
        i = v.push(norm([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2])) - 1;
        cache.set(k, i);
      }
      return i;
    };
    const nf: [number, number, number][] = [];
    for (const [a, b, c] of f) {
      const [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)];
      nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    f = nf;
  }
  return { v, f };
}

export function buildRock(
  p: { rong: number; cao: number; sau: number; gogh: number; chia: number },
  rng: Pcg32,
): MeshBuilder {
  const mb = new MeshBuilder();
  const seed = rng.int(0, 1 << 30);
  const { v, f } = icosphere(p.chia);
  const pts = v.map((d) => {
    const r = 1 + p.gogh * fbm(seed, [d[0] * 1.7, d[1] * 1.7, d[2] * 1.7], 4);
    const q: V3 = [(d[0] * r * p.rong) / 2, ((d[1] * r + 0.35) * p.cao) / 1.35, (d[2] * r * p.sau) / 2];
    return [q[0], Math.max(0, q[1]), q[2]] as V3; // cắt đáy phẳng, chôn nhẹ
  });
  for (const [a, b, c] of f) mb.face('da', [pts[a] as V3, pts[b] as V3, pts[c] as V3]);
  return mb;
}

export function buildStump(p: { banKinh: number; cao: number; re: number; canh: number }, rng: Pcg32): MeshBuilder {
  const mb = new MeshBuilder();
  const n = p.canh;
  const roots = Array.from({ length: p.re }, () => rng.float() * Math.PI * 2).sort((a, b) => a - b);
  const prof: [number, number][] = [
    [1.45, 0],
    [1.15, 0.12],
    [1, 0.35],
    [0.97, 0.7],
    [0.95, 1],
  ];
  const rings = prof.map(([k, y], ri) =>
    Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2;
      let bump = 0;
      for (const ra of roots) bump += Math.max(0, Math.cos(a - ra)) ** 8 * (ri === 0 ? 0.6 : ri === 1 ? 0.25 : 0);
      const r = p.banKinh * (k + bump);
      return [r * Math.cos(a), y * p.cao, r * Math.sin(a)] as V3;
    }),
  );
  for (let k = 0; k + 1 < rings.length; k++)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [lo, hi] = [rings[k] as V3[], rings[k + 1] as V3[]];
      mb.face('go', [lo[i] as V3, hi[i] as V3, hi[j] as V3, lo[j] as V3]);
    }
  mb.face('go', [...(rings[rings.length - 1] as V3[])].reverse());
  return mb;
}

const n = (min: number, max: number, d: number, integer = false) => ({
  type: integer ? 'integer' : 'number',
  minimum: min,
  maximum: max,
  default: d,
});
const pick = (params: Record<string, unknown>, s: Record<string, { default: number }>): Record<string, number> =>
  Object.fromEntries(
    Object.entries(s).map(([k, d]) => [k, typeof params[k] === 'number' ? (params[k] as number) : d.default]),
  );

const ROCK = {
  rong: n(0.2, 6, 1.2),
  cao: n(0.1, 4, 0.7),
  sau: n(0.2, 6, 1),
  gogh: n(0, 0.45, 0.22),
  chia: n(1, 4, 3, true),
};
const STUMP = { banKinh: n(0.1, 1.2, 0.3), cao: n(0.1, 1.5, 0.5), re: n(0, 8, 5, true), canh: n(6, 24, 14, true) };

registerGenerator({
  family: 'da',
  version: '1.0.0',
  capKind: 'prop-nho',
  paramsSchema: { type: 'object', additionalProperties: false, properties: ROCK },
  build: (params, rng) => buildRock(pick(params, ROCK) as never, rng),
});
registerGenerator({
  family: 'goc-cay',
  version: '1.0.0',
  capKind: 'prop-nho',
  paramsSchema: { type: 'object', additionalProperties: false, properties: STUMP },
  build: (params, rng) => buildStump(pick(params, STUMP) as never, rng),
});
