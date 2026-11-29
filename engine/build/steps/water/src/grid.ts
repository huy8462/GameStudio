// T-0033 (PSC-WLD-09, MOD-WLD-09 phần thuần): lưới nước theo ô và độ sâu, không I/O.
// Ô (bước cellM·cellFactor, trùng lưới collider LOD1) thuộc một vùng nước khi tâm ô nằm trong đa giác của vùng
// (hoặc mask-water khi vùng khai maskRef) và đáy dưới mặt nước. Mặt nước là các ô đó ở y = level (tier Thấp/Vừa
// không cần mép mịn: địa hình che phần thừa). Độ sâu = level − H (m), lấy lớn nhất giữa các vùng.

export interface WaterBody {
  id: string;
  kind: string;
  level: number;
  depth?: number;
  flow?: number;
  polygon?: [number, number][];
  maskRef?: string;
}

export interface Grid {
  x0: number;
  z0: number;
  cellM: number;
  width: number; // số đỉnh theo x
  height: number; // số đỉnh theo z
}

export function pointInPolygon(x: number, z: number, poly: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i] ?? [0, 0];
    const [xj, zj] = poly[j] ?? [0, 0];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export interface WaterResult {
  /** Độ sâu tại đỉnh lưới (m), 0 ngoài nước; hàng theo z. */
  depth: Float32Array<ArrayBuffer>;
  /** Tam giác mặt nước: vị trí float32 [x, y, z]…, chỉ số. */
  positions: Float32Array<ArrayBuffer>;
  indices: Uint32Array<ArrayBuffer>;
  cells: number;
  bodies: { id: string; kind: string; level: number; flow: number; cells: number; maxDepth: number }[];
}

/**
 * h(x, z): độ cao địa hình; inMask(x, z): ô thuộc mask-water (cho vùng có maskRef).
 * Thứ tự tam giác mặt +Y theo glTF (ngược chiều kim đồng hồ khi nhìn từ trên).
 */
export function buildWater(
  bodies: readonly WaterBody[],
  g: Grid,
  h: (x: number, z: number) => number,
  inMask: (x: number, z: number) => boolean,
): WaterResult {
  const depth = new Float32Array(g.width * g.height);
  const pos: number[] = [];
  const idx: number[] = [];
  const stats: WaterResult['bodies'] = [];
  for (const b of [...bodies].sort((p, q) => (p.id < q.id ? -1 : 1))) {
    const inside = (x: number, z: number): boolean =>
      b.polygon ? pointInPolygon(x, z, b.polygon) : b.maskRef !== undefined ? inMask(x, z) : false;
    let cells = 0;
    let maxDepth = 0;
    for (let r = 0; r < g.height; r++) {
      for (let c = 0; c < g.width; c++) {
        const x = g.x0 + c * g.cellM;
        const z = g.z0 + r * g.cellM;
        if (!inside(x, z)) continue;
        const d = Math.max(0, b.level - h(x, z));
        const k = r * g.width + c;
        depth[k] = Math.max(depth[k] ?? 0, d);
        maxDepth = Math.max(maxDepth, d);
      }
    }
    for (let r = 0; r < g.height - 1; r++) {
      for (let c = 0; c < g.width - 1; c++) {
        const x = g.x0 + (c + 0.5) * g.cellM;
        const z = g.z0 + (r + 0.5) * g.cellM;
        if (!inside(x, z)) continue;
        const corners = [
          h(x - g.cellM / 2, z - g.cellM / 2),
          h(x + g.cellM / 2, z - g.cellM / 2),
          h(x - g.cellM / 2, z + g.cellM / 2),
          h(x + g.cellM / 2, z + g.cellM / 2),
        ];
        if (Math.min(...corners) >= b.level) continue; // đáy cả ô cao hơn mặt nước
        const base = pos.length / 3;
        const x0 = g.x0 + c * g.cellM;
        const z0 = g.z0 + r * g.cellM;
        pos.push(
          x0,
          b.level,
          z0,
          x0 + g.cellM,
          b.level,
          z0,
          x0,
          b.level,
          z0 + g.cellM,
          x0 + g.cellM,
          b.level,
          z0 + g.cellM,
        );
        idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
        cells++;
      }
    }
    stats.push({
      id: b.id,
      kind: b.kind,
      level: b.level,
      flow: b.flow ?? 0,
      cells,
      maxDepth: Math.round(maxDepth * 100) / 100,
    });
  }
  return {
    depth,
    positions: Float32Array.from(pos),
    indices: Uint32Array.from(idx),
    cells: stats.reduce((s, b) => s + b.cells, 0),
    bodies: stats,
  };
}

/** Độ sâu (m) → u8, 0,1 m mỗi bậc, kẹp 25,5 m. */
export function depthBytes(depth: Float32Array): Uint8Array {
  return Uint8Array.from(depth, (d) => Math.min(255, Math.round(d * 10)));
}
