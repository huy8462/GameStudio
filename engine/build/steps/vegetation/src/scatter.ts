// T-0035 (PSC-WLD-10 ALG-WLD-10, DTO-WLD-04): rải điểm Poisson (Bridson) tất định và lọc theo luật; thuần, không I/O.
import type { Pcg32 } from '@gamestudio/rng';

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** Bridson: điểm cách nhau ≥ r trong hình chữ nhật, k ứng viên mỗi điểm hoạt động; thứ tự sinh theo rng. */
export function bridson(rect: Rect, r: number, k: number, rng: Pcg32): [number, number][] {
  const cell = r / Math.SQRT2;
  const gw = Math.max(1, Math.ceil((rect.x1 - rect.x0) / cell));
  const gh = Math.max(1, Math.ceil((rect.z1 - rect.z0) / cell));
  const grid = new Int32Array(gw * gh).fill(-1);
  const pts: [number, number][] = [];
  const active: number[] = [];
  const put = (x: number, z: number): void => {
    const i = pts.length;
    pts.push([x, z]);
    active.push(i);
    grid[Math.floor((z - rect.z0) / cell) * gw + Math.floor((x - rect.x0) / cell)] = i;
  };
  put(rect.x0 + rng.float() * (rect.x1 - rect.x0), rect.z0 + rng.float() * (rect.z1 - rect.z0));
  while (active.length > 0) {
    const ai = rng.int(0, active.length - 1);
    const [px, pz] = pts[active[ai] ?? 0] ?? [0, 0];
    let placed = false;
    for (let t = 0; t < k; t++) {
      const a = rng.float() * Math.PI * 2;
      const d = r * (1 + rng.float());
      const x = px + Math.cos(a) * d;
      const z = pz + Math.sin(a) * d;
      if (x < rect.x0 || x >= rect.x1 || z < rect.z0 || z >= rect.z1) continue;
      const cx = Math.floor((x - rect.x0) / cell);
      const cz = Math.floor((z - rect.z0) / cell);
      let ok = true;
      for (let dz = -2; dz <= 2 && ok; dz++) {
        for (let dx = -2; dx <= 2 && ok; dx++) {
          const gx = cx + dx;
          const gz = cz + dz;
          if (gx < 0 || gz < 0 || gx >= gw || gz >= gh) continue;
          const j = grid[gz * gw + gx] ?? -1;
          if (j < 0) continue;
          const [qx, qz] = pts[j] ?? [0, 0];
          if ((qx - x) ** 2 + (qz - z) ** 2 < r * r) ok = false;
        }
      }
      if (ok) {
        put(x, z);
        placed = true;
        break;
      }
    }
    if (!placed) active.splice(ai, 1);
  }
  return pts;
}

export interface Instance {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  species: number;
}

export interface LayerRule {
  densityPerHa: number;
  minSpacing: number;
  maxSlope: number;
  scale: [number, number];
  weights: number[];
  /** Diện tích (m²) vùng đã rải Poisson, để tính mật độ ứng viên thực. */
  areaM2: number;
}

/**
 * Lọc điểm Poisson: trong vùng (inArea), dốc ≤ maxSlope, không ở nước, giữ theo xác suất để đạt densityPerHa
 * (so với mật độ ứng viên đo được); chọn loài theo trọng số, yaw, tỉ lệ.
 */
export function placeLayer(
  pts: readonly [number, number][],
  rule: LayerRule,
  rng: Pcg32,
  q: {
    inArea: (x: number, z: number) => boolean;
    slopeDeg: (x: number, z: number) => number;
    inWater: (x: number, z: number) => boolean;
    height: (x: number, z: number) => number;
  },
): Instance[] {
  // Mật độ ứng viên thực của Bridson (đo, không ước lượng 1/(πr²·0,7) của DDD: Bridson dày hơn khoảng 40 %).
  const maxPerHa = (pts.length / Math.max(rule.areaM2, 1)) * 10000;
  const keep = Math.min(1, rule.densityPerHa / maxPerHa);
  const total = rule.weights.reduce((s, w) => s + w, 0);
  const out: Instance[] = [];
  for (const [x, z] of pts) {
    // Luôn rút đủ số ngẫu nhiên cho mỗi điểm để kết quả không phụ thuộc thứ tự lọc.
    const u = rng.float();
    const pick = rng.float() * total;
    const yaw = rng.float() * Math.PI * 2;
    const s = rng.float();
    if (u > keep || !q.inArea(x, z) || q.inWater(x, z) || q.slopeDeg(x, z) > rule.maxSlope) continue;
    let acc = 0;
    let species = rule.weights.length - 1;
    for (let i = 0; i < rule.weights.length; i++) {
      acc += rule.weights[i] ?? 0;
      if (pick < acc) {
        species = i;
        break;
      }
    }
    out.push({ x, y: q.height(x, z), z, yaw, scale: rule.scale[0] + (rule.scale[1] - rule.scale[0]) * s, species });
  }
  return out;
}

/** DTO-WLD-04 GSIN: header 16 byte ('GSIN', ver 1, flags 0, count, assetIdx 0) + count × float32[8], sắp theo chunk. */
export function encodeInstances(
  list: readonly Instance[],
  chunkM: number,
): { bin: Buffer; chunks: Record<string, [number, number]> } {
  const key = (i: Instance): [number, number] => [Math.floor(i.x / chunkM), Math.floor(i.z / chunkM)];
  const sorted = [...list].sort((a, b) => {
    const [ax, az] = key(a);
    const [bx, bz] = key(b);
    return ax - bx || az - bz || a.x - b.x || a.z - b.z;
  });
  const bin = Buffer.alloc(16 + sorted.length * 32);
  bin.write('GSIN', 0, 'ascii');
  bin.writeUInt16LE(1, 4);
  bin.writeUInt16LE(0, 6);
  bin.writeUInt32LE(sorted.length, 8);
  bin.writeUInt32LE(0, 12);
  const chunks: Record<string, [number, number]> = {};
  sorted.forEach((it, i) => {
    const o = 16 + i * 32;
    for (const [k, v] of [it.x, it.y, it.z, it.yaw, 0, 0, it.scale, it.species].entries())
      bin.writeFloatLE(v, o + k * 4);
    const [cx, cz] = key(it);
    const c = `${cx}_${cz}`;
    const e = chunks[c];
    if (e) e[1]++;
    else chunks[c] = [i, 1];
  });
  return { bin, chunks };
}
