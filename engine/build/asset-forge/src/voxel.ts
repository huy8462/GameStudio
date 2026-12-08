// T-0064 (FR-AST-07, 13; MOD-AST-07; PSC-AST-05; game mẫu E7 "Lữ Khách Khối Vuông", phong cách khối vuông). Họ `khoi`:
// lưới voxel (cạnh voxelM), mỗi ô một khe vật liệu (màu đặc qua materialRefs), chỉ phát mặt lộ (ô kề trống) → ít tam giác.
// kieu: cay (thân + tán khối), da (khối đá lởm chởm), quang (đá có vân quặng), bui (bụi có quả), tu-do (hộp khai báo
// trong `hop`: [x, y, z, rộng, cao, sâu, khe] theo đơn vị voxel). Gốc: tâm đáy. Ngẫu nhiên chỉ qua rng (tất định).
import type { Pcg32 } from '@gamestudio/rng';

import { MeshBuilder, type V3 } from './mesh.js';
import { registerGenerator } from './registry.js';

export class VoxelGrid {
  readonly cells = new Map<string, string>();
  set(x: number, y: number, z: number, slot: string): void {
    this.cells.set(`${x},${y},${z}`, slot);
  }
  has(x: number, y: number, z: number): boolean {
    return this.cells.has(`${x},${y},${z}`);
  }
  fill(x: number, y: number, z: number, w: number, h: number, d: number, slot: string): void {
    for (let i = 0; i < w; i++)
      for (let j = 0; j < h; j++) for (let k = 0; k < d; k++) this.set(x + i, y + j, z + k, slot);
  }
}

// Mặt theo thứ tự đỉnh của MeshBuilder.box (ngược kim đồng hồ nhìn từ ngoài): [hướng kề, chỉ số góc].
const FACES: [V3, number[]][] = [
  [
    [0, -1, 0],
    [0, 1, 2, 3],
  ],
  [
    [0, 1, 0],
    [7, 6, 5, 4],
  ],
  [
    [0, 0, -1],
    [0, 4, 5, 1],
  ],
  [
    [1, 0, 0],
    [1, 5, 6, 2],
  ],
  [
    [0, 0, 1],
    [2, 6, 7, 3],
  ],
  [
    [-1, 0, 0],
    [3, 7, 4, 0],
  ],
];

/** Phát mặt lộ, căn giữa theo x/z của bao ô (tâm đáy ở gốc). Duyệt ô theo khoá đã sắp → glb tất định. */
export function emitGrid(mb: MeshBuilder, g: VoxelGrid, m: number): void {
  const keys = [...g.cells.keys()].sort();
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity,
    y0 = Infinity;
  const pts = keys.map((k) => k.split(',').map(Number) as V3);
  for (const [x, y, z] of pts) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x + 1);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z + 1);
    y0 = Math.min(y0, y);
  }
  const ox = (x0 + x1) / 2,
    oz = (z0 + z1) / 2;
  keys.forEach((key, i) => {
    const [x, y, z] = pts[i] as V3;
    const slot = g.cells.get(key) as string;
    const bx = (x - ox) * m,
      by = (y - y0) * m,
      bz = (z - oz) * m;
    const c: V3[] = [
      [bx, by, bz],
      [bx + m, by, bz],
      [bx + m, by, bz + m],
      [bx, by, bz + m],
      [bx, by + m, bz],
      [bx + m, by + m, bz],
      [bx + m, by + m, bz + m],
      [bx, by + m, bz + m],
    ];
    for (const [d, idx] of FACES)
      if (!g.has(x + d[0], y + d[1], z + d[2]))
        mb.face(
          slot,
          idx.map((j) => c[j] as V3),
        );
  });
}

type P = Record<string, unknown>;
const n = (p: P, k: string, d: number): number => (typeof p[k] === 'number' ? (p[k] as number) : d);

function tree(g: VoxelGrid, p: P, rng: Pcg32): void {
  const h = Math.round(n(p, 'than', 5)),
    r = Math.round(n(p, 'tan', 2));
  g.fill(0, 0, 0, 1, h, 1, 'go');
  // Tán: r + 1 lớp từ ngọn thân trở lên, lớp trên cùng thu nhỏ 1; góc vuông của mỗi lớp bỏ ngẫu nhiên (bo tròn khối).
  for (let k = 0; k <= r; k++) {
    const rr = k === r ? Math.max(1, r - 1) : r;
    for (let x = -rr; x <= rr; x++)
      for (let z = -rr; z <= rr; z++) {
        const corner = Math.abs(x) === rr && Math.abs(z) === rr;
        if (corner && rng.float() < 0.7) continue;
        g.set(x, h - 1 + k, z, 'la');
      }
  }
}

function blob(g: VoxelGrid, p: P, rng: Pcg32, slot: string, extra?: string): void {
  const r = Math.round(n(p, 'banKinh', 2)),
    h = Math.round(n(p, 'cao', 2));
  for (let x = -r; x <= r; x++)
    for (let z = -r; z <= r; z++)
      for (let y = 0; y < h; y++) {
        const f = (x * x + z * z) / ((r + 0.5) * (r + 0.5)) + (y / h) * 0.6;
        if (f > 1 || (f > 0.7 && rng.float() < 0.5)) continue;
        g.set(x, y, z, extra && rng.float() < n(p, 'tiLe', 0.2) ? extra : slot);
      }
  if (!g.has(0, 0, 0)) g.set(0, 0, 0, slot);
}

export function buildVoxel(p: P, rng: Pcg32): MeshBuilder {
  const g = new VoxelGrid();
  const kieu = String(p['kieu']);
  if (kieu === 'cay') tree(g, p, rng);
  else if (kieu === 'da') blob(g, p, rng, 'da');
  else if (kieu === 'quang') blob(g, p, rng, 'da', 'quang');
  else if (kieu === 'bui') blob(g, p, rng, 'la', 'qua');
  else
    for (const b of (p['hop'] as unknown[][] | undefined) ?? []) {
      const [x, y, z, w, h, d, s] = b as [number, number, number, number, number, number, string];
      g.fill(x, y, z, w, h, d, s);
    }
  const mb = new MeshBuilder();
  emitGrid(mb, g, n(p, 'voxelM', 0.5));
  return mb;
}

const hop = {
  type: 'array',
  items: {
    type: 'array',
    minItems: 7,
    maxItems: 7,
    prefixItems: [
      { type: 'integer' },
      { type: 'integer' },
      { type: 'integer' },
      { type: 'integer', minimum: 1 },
      { type: 'integer', minimum: 1 },
      { type: 'integer', minimum: 1 },
      { type: 'string', pattern: '^[a-z_]{1,16}$' },
    ],
  },
  maxItems: 256,
};

registerGenerator({
  family: 'khoi',
  version: '1.1.0',
  capKind: 'prop-vua',
  lodKeep: true,
  paramsSchema: {
    type: 'object',
    required: ['kieu'],
    additionalProperties: false,
    properties: {
      kieu: { enum: ['cay', 'da', 'quang', 'bui', 'tu-do'] },
      voxelM: { type: 'number', minimum: 0.1, maximum: 2, default: 0.5 },
      than: { type: 'integer', minimum: 2, maximum: 16 },
      tan: { type: 'integer', minimum: 1, maximum: 5 },
      banKinh: { type: 'integer', minimum: 1, maximum: 6 },
      cao: { type: 'integer', minimum: 1, maximum: 8 },
      tiLe: { type: 'number', minimum: 0, maximum: 1 },
      hop,
    },
  },
  build: (params, rng) => buildVoxel(params, rng),
});
