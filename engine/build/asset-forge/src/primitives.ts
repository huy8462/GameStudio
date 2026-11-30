// T-0042 (FR-AST-07; MOD-AST-07; PSC-AST-05). Thư viện primitive tham số tối thiểu: cột, dầm, mái, tường, cửa, bậc, hàng
// rào, đá tảng, thùng, chum, bàn, ghế. Mỗi primitive: schema tham số (JSON Schema 2020-12, có mặc định) + hàm dựng vào
// MeshBuilder tại gốc (tâm đáy). Khe vật liệu: 'go' (gỗ), 'da' (đá), 'ngoi' (mái), 'tuong', 'dat' (gốm), 'kim'.
import type { Pcg32 } from '@gamestudio/rng';

import type { MeshBuilder } from './mesh.js';
import { type V3 } from './mesh.js';

type P = Record<string, number>;
export interface PrimitiveDef {
  schema: {
    type: 'object';
    properties: Record<string, { type: 'number' | 'integer'; minimum: number; maximum: number; default: number }>;
    additionalProperties: false;
  };
  build: (mb: MeshBuilder, p: P, rng: Pcg32, at?: V3, yaw?: number) => void;
}

const num = (min: number, max: number, def: number, integer = false) =>
  ({ type: integer ? 'integer' : 'number', minimum: min, maximum: max, default: def }) as const;
const def = (properties: PrimitiveDef['schema']['properties'], build: PrimitiveDef['build']): PrimitiveDef => ({
  schema: { type: 'object', properties, additionalProperties: false },
  build,
});
const O: V3 = [0, 0, 0];

export const PRIMITIVES: Readonly<Record<string, PrimitiveDef>> = {
  cot: def({ cao: num(0.5, 8, 3), banKinh: num(0.05, 0.6, 0.12), canh: num(4, 16, 8, true) }, (mb, p, _r, at = O) =>
    mb.frustum(
      'go',
      at,
      p['banKinh'] as number,
      (p['banKinh'] as number) * 0.92,
      p['cao'] as number,
      p['canh'] as number,
    ),
  ),
  dam: def(
    { dai: num(0.5, 10, 3), rong: num(0.05, 0.5, 0.14), cao: num(0.05, 0.6, 0.18) },
    (mb, p, _r, at = O, yaw = 0) =>
      mb.box('go', at, [p['dai'] as number, p['cao'] as number, p['rong'] as number], yaw),
  ),
  mai: def(
    { dai: num(1, 20, 5), rong: num(1, 14, 4), cao: num(0.3, 5, 1.6), chia: num(0, 1.5, 0.4) },
    (mb, p, _r, at = O, yaw = 0) => {
      const [l, w, h, o] = [p['dai'] as number, p['rong'] as number, p['cao'] as number, p['chia'] as number];
      const R = (x: number, y: number, z: number): V3 => {
        const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
        return [at[0] + x * c - z * s, at[1] + y, at[2] + x * s + z * c];
      };
      const [hx, hz] = [l / 2 + o, w / 2 + o];
      // Mái hai mái (gable): hai mặt nghiêng + hai đầu hồi tam giác.
      mb.face('ngoi', [R(-hx, 0, -hz), R(-hx, h, 0), R(hx, h, 0), R(hx, 0, -hz)]);
      mb.face('ngoi', [R(hx, 0, hz), R(hx, h, 0), R(-hx, h, 0), R(-hx, 0, hz)]);
      mb.face('tuong', [R(-l / 2, 0, hz - o), R(-l / 2, h * (1 - o / hz), 0), R(-l / 2, 0, -hz + o)]);
      mb.face('tuong', [R(l / 2, 0, -hz + o), R(l / 2, h * (1 - o / hz), 0), R(l / 2, 0, hz - o)]);
    },
  ),
  tuong: def({ dai: num(0.5, 10, 3), cao: num(0.5, 6, 2.4), day: num(0.05, 0.6, 0.15) }, (mb, p, _r, at = O, yaw = 0) =>
    mb.box('tuong', at, [p['dai'] as number, p['cao'] as number, p['day'] as number], yaw),
  ),
  cua: def({ rong: num(0.5, 3, 0.9), cao: num(1, 3.5, 2), day: num(0.03, 0.2, 0.05) }, (mb, p, _r, at = O, yaw = 0) => {
    const [w, h, d] = [p['rong'] as number, p['cao'] as number, p['day'] as number];
    mb.box('go', at, [w, h, d], yaw);
    const k = 0.06; // khung
    mb.box('go', [at[0], at[1] + h, at[2]], [w + 2 * k, k, d * 2], yaw);
  }),
  bac: def(
    { soBac: num(1, 12, 3, true), rong: num(0.5, 4, 1.2), cao: num(0.08, 0.3, 0.16), sau: num(0.2, 0.5, 0.3) },
    (mb, p, _r, at = O, yaw = 0) => {
      const n = p['soBac'] as number;
      for (let i = 0; i < n; i++) {
        const z = (n - 1 - i) * (p['sau'] as number) * 0.5;
        mb.box(
          'da',
          [at[0] - Math.sin(yaw) * z, at[1], at[2] + Math.cos(yaw) * z],
          [p['rong'] as number, (i + 1) * (p['cao'] as number), ((p['sau'] as number) * (n - i)) / n],
          yaw,
        );
      }
    },
  ),
  hangRao: def(
    { dai: num(1, 20, 4), cao: num(0.4, 2, 1), khoang: num(0.1, 0.5, 0.25) },
    (mb, p, _r, at = O, yaw = 0) => {
      const [l, h, g] = [p['dai'] as number, p['cao'] as number, p['khoang'] as number];
      const n = Math.max(2, Math.round(l / g));
      const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
      for (let i = 0; i <= n; i++) {
        const x = -l / 2 + (i * l) / n;
        mb.box('go', [at[0] + x * c, at[1], at[2] + x * s], [0.05, h, 0.05], yaw);
      }
      for (const y of [h * 0.3, h * 0.75]) mb.box('go', [at[0], at[1] + y, at[2]], [l, 0.05, 0.04], yaw);
    },
  ),
  daTang: def(
    { kichThuoc: num(0.2, 3, 0.8), meo: num(0, 0.4, 0.2), canh: num(5, 12, 7, true) },
    (mb, p, rng, at = O) => {
      const n = p['canh'] as number;
      const r = (p['kichThuoc'] as number) / 2;
      const prof: [number, number][] = [];
      const rings = 4;
      for (let k = 0; k <= rings; k++) {
        const v = k / rings;
        const rr =
          r * Math.sin(Math.PI * (0.15 + 0.85 * v) * 0.98 + 0.05) * (1 + (p['meo'] as number) * (rng.float() - 0.5));
        prof.push([k === rings ? 0.0001 : rr, v * r * 1.3]);
      }
      mb.lathe('da', at, prof, n);
    },
  ),
  thung: def({ rong: num(0.2, 2, 0.6), cao: num(0.2, 2, 0.5), sau: num(0.2, 2, 0.6) }, (mb, p, _r, at = O, yaw = 0) =>
    mb.box('go', at, [p['rong'] as number, p['cao'] as number, p['sau'] as number], yaw),
  ),
  chum: def(
    { cao: num(0.2, 1.5, 0.6), phinh: num(0.1, 0.6, 0.28), mieng: num(0.05, 0.4, 0.14), canh: num(8, 32, 16, true) },
    (mb, p, _r, at = O) => {
      const [h, b, m] = [p['cao'] as number, p['phinh'] as number, p['mieng'] as number];
      const prof: [number, number][] = [
        [0.0001, 0],
        [b * 0.6, 0],
        [b * 0.9, h * 0.15],
        [b, h * 0.4],
        [b * 0.85, h * 0.7],
        [m, h * 0.9],
        [m * 1.15, h],
      ];
      mb.lathe('dat', at, prof, p['canh'] as number);
    },
  ),
  ban: def(
    { dai: num(0.5, 3, 1.2), rong: num(0.4, 1.5, 0.7), cao: num(0.3, 1.1, 0.75) },
    (mb, p, _r, at = O, yaw = 0) => {
      const [l, w, h] = [p['dai'] as number, p['rong'] as number, p['cao'] as number];
      mb.box('go', [at[0], at[1] + h - 0.04, at[2]], [l, 0.04, w], yaw);
      const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
      for (const [x, z] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        const lx = x * (l / 2 - 0.06);
        const lz = z * (w / 2 - 0.06);
        mb.box('go', [at[0] + lx * c - lz * s, at[1], at[2] + lx * s + lz * c], [0.05, h - 0.04, 0.05], yaw);
      }
    },
  ),
  ghe: def(
    { rong: num(0.3, 0.8, 0.45), cao: num(0.3, 0.6, 0.45), tua: num(0, 0.8, 0.45) },
    (mb, p, rng, at = O, yaw = 0) => {
      PRIMITIVES['ban']?.build(
        mb,
        { dai: p['rong'] as number, rong: p['rong'] as number, cao: p['cao'] as number },
        rng,
        at,
        yaw,
      );
      const t = p['tua'] as number;
      if (t > 0) {
        const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
        const z = -(p['rong'] as number) / 2 + 0.02;
        mb.box('go', [at[0] - z * s, at[1] + (p['cao'] as number), at[2] + z * c], [p['rong'] as number, t, 0.03], yaw);
      }
    },
  ),
};

/** Điền mặc định từ schema cho tham số thiếu. */
export function withDefaults(d: PrimitiveDef, p: Readonly<Record<string, unknown>>): P {
  const out: P = {};
  for (const [k, s] of Object.entries(d.schema.properties))
    out[k] = typeof p[k] === 'number' ? (p[k] as number) : s.default;
  return out;
}
