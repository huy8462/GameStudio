// T-0042 (MOD-AST-07; PSC-AST-05; FR-AST-07, 10). Dựng lưới thủ tục cho generator: mỗi phần (part) gắn một khe vật liệu;
// khối hộp, lăng trụ n cạnh (trụ, nón cụt), lăng trụ tam giác (mái), tròn xoay (chum). UV0 chiếu hộp theo mét (vật liệu
// lát), pháp tuyến phẳng theo mặt (low-poly) hoặc trơn (tròn xoay). Thứ tự đỉnh/chỉ số tất định.

export type V3 = [number, number, number];

export interface Part {
  slot: string;
  pos: number[];
  nrm: number[];
  uv: number[];
  idx: number[];
}

export class MeshBuilder {
  readonly parts = new Map<string, Part>();

  part(slot: string): Part {
    let p = this.parts.get(slot);
    if (!p) this.parts.set(slot, (p = { slot, pos: [], nrm: [], uv: [], idx: [] }));
    return p;
  }

  /** Mặt phẳng lồi (đỉnh theo chiều ngược kim đồng hồ khi nhìn từ phía pháp tuyến), UV chiếu theo trục trội của pháp tuyến. */
  face(slot: string, vs: V3[]): void {
    const p = this.part(slot);
    const [a, b, c] = vs as [V3, V3, V3];
    const u: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = norm([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
    const ax =
      Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2])
        ? 0
        : Math.abs(n[1]) >= Math.abs(n[2])
          ? 1
          : 2;
    const base = p.pos.length / 3;
    for (const q of vs) {
      p.pos.push(...q);
      p.nrm.push(...n);
      p.uv.push(...(ax === 0 ? [q[2], q[1]] : ax === 1 ? [q[0], q[2]] : [q[0], q[1]]));
    }
    for (let i = 1; i + 1 < vs.length; i++) p.idx.push(base, base + i, base + i + 1);
  }

  /** Hộp trục thẳng, tâm đáy (cx, y0, cz), kích thước sx × sy × sz, quay quanh Y góc yaw (rad). */
  box(slot: string, c: V3, s: V3, yaw = 0): void {
    const [hx, hz] = [s[0] / 2, s[2] / 2];
    const corner = (x: number, y: number, z: number): V3 => rot([x, y, z], c, yaw);
    const y0 = 0;
    const y1 = s[1];
    const p = [
      corner(-hx, y0, -hz),
      corner(hx, y0, -hz),
      corner(hx, y0, hz),
      corner(-hx, y0, hz),
      corner(-hx, y1, -hz),
      corner(hx, y1, -hz),
      corner(hx, y1, hz),
      corner(-hx, y1, hz),
    ] as V3[];
    const f = (i: number[]): void =>
      this.face(
        slot,
        i.map((k) => p[k] as V3),
      );
    f([0, 1, 2, 3]); // đáy (pháp tuyến −Y)
    f([7, 6, 5, 4]); // đỉnh (+Y)
    f([0, 4, 5, 1]);
    f([1, 5, 6, 2]);
    f([2, 6, 7, 3]);
    f([3, 7, 4, 0]);
  }

  /** Nón cụt n cạnh trục Y từ y0 tới y1, bán kính r0 → r1 (trụ khi r0 = r1), có nắp. */
  frustum(slot: string, c: V3, r0: number, r1: number, h: number, n: number, caps = true): void {
    const ring = (r: number, y: number): V3[] =>
      Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2;
        return [c[0] + r * Math.cos(a), c[1] + y, c[2] + r * Math.sin(a)] as V3;
      });
    const lo = ring(r0, 0);
    const hi = ring(r1, h);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.face(slot, [lo[i] as V3, hi[i] as V3, hi[j] as V3, lo[j] as V3]);
    }
    if (caps) {
      if (r0 > 0) this.face(slot, [...lo]);
      if (r1 > 0) this.face(slot, [...hi].reverse());
    }
  }

  /** Tròn xoay quanh trục Y theo biên dạng [(r, y)] từ dưới lên; pháp tuyến trơn theo vòng. */
  lathe(slot: string, c: V3, profile: [number, number][], n: number): void {
    const p = this.part(slot);
    const base = p.pos.length / 3;
    for (let k = 0; k < profile.length; k++) {
      const [r, y] = profile[k] as [number, number];
      const prev = profile[Math.max(0, k - 1)] as [number, number];
      const next = profile[Math.min(profile.length - 1, k + 1)] as [number, number];
      const dr = next[0] - prev[0];
      const dy = next[1] - prev[1];
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const [ca, sa] = [Math.cos(a), Math.sin(a)];
        p.pos.push(c[0] + r * ca, c[1] + y, c[2] + r * sa);
        const nn = norm([dy * ca, -dr, dy * sa]);
        p.nrm.push(...nn);
        p.uv.push(i / n, y);
      }
    }
    for (let k = 0; k + 1 < profile.length; k++)
      for (let i = 0; i < n; i++) {
        const a = base + k * (n + 1) + i;
        const b = a + n + 1;
        p.idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
  }
}

export function norm(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export function rot(q: V3, c: V3, yaw: number): V3 {
  const [s, k] = [Math.sin(yaw), Math.cos(yaw)];
  return [c[0] + q[0] * k - q[2] * s, c[1] + q[1], c[2] + q[0] * s + q[2] * k];
}

export function bounds(b: MeshBuilder): { min: V3; max: V3 } {
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of b.parts.values())
    for (let i = 0; i < p.pos.length; i += 3)
      for (let a = 0; a < 3; a++) {
        const v = p.pos[i + a] as number;
        if (v < (min[a] as number)) min[a] = v;
        if (v > (max[a] as number)) max[a] = v;
      }
  return { min, max };
}

export function triCount(b: MeshBuilder): number {
  let n = 0;
  for (const p of b.parts.values()) n += p.idx.length / 3;
  return n;
}
