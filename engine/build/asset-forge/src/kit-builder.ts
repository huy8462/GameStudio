// T-0043 (MOD-AST-09 kit-builder; PSC-AST-05 kit; FR-AST-11; AC-03-03). Lắp công trình từ module kit theo lưới gian:
// spec {gian (số gian), tang (số tầng), khauDo (m/gian), sau (m), caoTang (m), mai: 'hai-mai'|'bon-mai'|'mai-bang', doc
// (cao mái/m sâu), cua (số cửa mặt trước), cuaSo (bật/tắt), hien (m hiên trước, 0 = không)}. Cột ở mỗi đầu gian, tường
// giữa cột (mặt trước chừa ô cửa), dầm tầng, mái theo kiểu. Spec lưu như recipe (họ `nha`); biến thể đổi seed/khoảng an
// toàn không cần sửa mã (FR-AST-08). Ngẫu nhiên nhỏ (độ nghiêng mái, chiều cao cửa) theo rng của generator.
import type { Pcg32 } from '@gamestudio/rng';

import { MeshBuilder, type V3 } from './mesh.js';
import { PRIMITIVES } from './primitives.js';
import { registerGenerator } from './registry.js';

export interface KitSpec {
  gian: number;
  tang: number;
  khauDo: number;
  sau: number;
  caoTang: number;
  mai: 'hai-mai' | 'bon-mai' | 'mai-bang';
  doc: number;
  cua: number;
  cuaSo: boolean;
  hien: number;
}

export const KIT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    gian: { type: 'integer', minimum: 1, maximum: 7, default: 1 },
    tang: { type: 'integer', minimum: 1, maximum: 3, default: 1 },
    khauDo: { type: 'number', minimum: 2, maximum: 5, default: 3.2 },
    sau: { type: 'number', minimum: 2.5, maximum: 9, default: 4.5 },
    caoTang: { type: 'number', minimum: 2.2, maximum: 4.5, default: 2.8 },
    mai: { enum: ['hai-mai', 'bon-mai', 'mai-bang'], default: 'hai-mai' },
    doc: { type: 'number', minimum: 0.15, maximum: 0.9, default: 0.45 },
    cua: { type: 'integer', minimum: 1, maximum: 7, default: 1 },
    cuaSo: { type: 'boolean', default: true },
    hien: { type: 'number', minimum: 0, maximum: 2.5, default: 0 },
  },
} as const;

export function kitDefaults(p: Readonly<Record<string, unknown>>): KitSpec {
  const out: Record<string, unknown> = {};
  for (const [k, s] of Object.entries(KIT_SCHEMA.properties)) out[k] = p[k] ?? s.default;
  return out as unknown as KitSpec;
}

const C = (x: number, y: number, z: number): V3 => [x, y, z];

export function buildHouse(s: KitSpec, rng: Pcg32): MeshBuilder {
  const mb = new MeshBuilder();
  const W = s.gian * s.khauDo;
  const D = s.sau;
  const H = s.tang * s.caoTang;
  const x0 = -W / 2;
  const z0 = -D / 2;
  const P = (n: string): NonNullable<(typeof PRIMITIVES)[string]> =>
    PRIMITIVES[n] as NonNullable<(typeof PRIMITIVES)[string]>;
  // Nền bậc.
  mb.box('da', C(0, 0, s.hien / 2), [W + 0.6, 0.3, D + 0.6 + s.hien]);
  // Cột ở các đầu gian, hai hàng (trước, sau) + hàng hiên.
  const rows = s.hien > 0 ? [z0, -z0, z0 - s.hien] : [z0, -z0];
  for (let i = 0; i <= s.gian; i++)
    for (const z of rows) P('cot').build(mb, { cao: H, banKinh: 0.12, canh: 8 }, rng, C(x0 + i * s.khauDo, 0.3, z));
  // Cửa mặt trước: các gian giữa trước, đối xứng.
  const doorBays = new Set<number>();
  const mid = (s.gian - 1) / 2;
  const order = Array.from({ length: s.gian }, (_, i) => i).sort(
    (a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b,
  );
  for (const b of order.slice(0, Math.min(s.cua, s.gian))) doorBays.add(b);
  for (let t = 0; t < s.tang; t++) {
    const y = 0.3 + t * s.caoTang;
    for (let i = 0; i < s.gian; i++) {
      const cx = x0 + (i + 0.5) * s.khauDo;
      const len = s.khauDo - 0.24;
      // Tường sau, hai đầu hồi (chỉ gian đầu/cuối), tường trước chừa cửa.
      mb.box('tuong', C(cx, y, -z0), [len, s.caoTang, 0.15]);
      if (t === 0 && doorBays.has(i)) {
        const dh = 2.0 + 0.2 * rng.float();
        const dw = Math.min(1.4, len * 0.45);
        mb.box('tuong', C(cx - (len + dw) / 4, y, z0), [(len - dw) / 2, s.caoTang, 0.15]);
        mb.box('tuong', C(cx + (len + dw) / 4, y, z0), [(len - dw) / 2, s.caoTang, 0.15]);
        mb.box('tuong', C(cx, y + dh, z0), [dw, s.caoTang - dh, 0.15]);
        P('cua').build(mb, { rong: dw, cao: dh, day: 0.05 }, rng, C(cx, y, z0 - 0.1));
      } else {
        mb.box('tuong', C(cx, y, z0), [len, s.caoTang, 0.15]);
        if (s.cuaSo) mb.box('go', C(cx, y + 1.0, z0 - 0.09), [Math.min(1, len * 0.4), 0.9, 0.04]);
      }
    }
    for (const x of [x0, -x0]) mb.box('tuong', C(x, y, 0), [0.15, s.caoTang, D - 0.24]);
    // Dầm đỉnh tầng.
    for (const z of [z0, -z0])
      P('dam').build(mb, { dai: W + 0.3, rong: 0.16, cao: 0.2 }, rng, C(0, y + s.caoTang - 0.2, z));
  }
  // Mái.
  const yr = 0.3 + H;
  const depth = D + s.hien;
  const zc = -s.hien / 2;
  const tilt = s.doc * (0.95 + 0.1 * rng.float());
  if (s.mai === 'mai-bang') mb.box('ngoi', C(0, yr, zc), [W + 0.8, 0.25, depth + 0.8]);
  else if (s.mai === 'hai-mai')
    P('mai').build(mb, { dai: W, rong: depth, cao: tilt * depth * 0.5, chia: 0.5 }, rng, C(0, yr, zc));
  else {
    // Bốn mái: hai mái dài hình thang + hai mái hồi tam giác, nóc ngắn hơn chiều dài.
    const hx = W / 2 + 0.5;
    const hz = depth / 2 + 0.5;
    const h = tilt * depth * 0.5;
    const r = Math.max(0.2, hx - hz);
    const A = (x: number, y: number, z: number): V3 => C(x, yr + y, zc + z);
    mb.face('ngoi', [A(-hx, 0, -hz), A(-r, h, 0), A(r, h, 0), A(hx, 0, -hz)]);
    mb.face('ngoi', [A(hx, 0, hz), A(r, h, 0), A(-r, h, 0), A(-hx, 0, hz)]);
    mb.face('ngoi', [A(hx, 0, -hz), A(r, h, 0), A(hx, 0, hz)]);
    mb.face('ngoi', [A(-hx, 0, hz), A(-r, h, 0), A(-hx, 0, -hz)]);
  }
  return mb;
}

registerGenerator({
  family: 'nha',
  version: '1.0.0',
  capKind: 'nha',
  paramsSchema: KIT_SCHEMA,
  build: (params, rng) => buildHouse(kitDefaults(params), rng),
});
