// Hình học đa giác cho SCR-WLD-02 (FR-WLD-37, FR-WEB-25; TXT-WLD-01 "Vùng không được tự cắt"), vùng đàn (FR-CHR-43). T-0085.
export type Pt = readonly [number, number];

const cross = (o: Pt, a: Pt, b: Pt): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

function segHit(p1: Pt, p2: Pt, q1: Pt, q2: Pt): boolean {
  const d1 = cross(q1, q2, p1);
  const d2 = cross(q1, q2, p2);
  const d3 = cross(p1, p2, q1);
  const d4 = cross(p1, p2, q2);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Đa giác (đóng ngầm) tự cắt: hai cạnh không kề nhau cắt nhau thật sự. */
export function selfIntersects(poly: readonly Pt[]): boolean {
  const n = poly.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a1 = poly[i] as Pt;
    const a2 = poly[(i + 1) % n] as Pt;
    for (let j = i + 1; j < n; j++) {
      if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue;
      if (segHit(a1, a2, poly[j] as Pt, poly[(j + 1) % n] as Pt)) return true;
    }
  }
  return false;
}

/** Diện tích (m², shoelace, luôn dương). */
export function area(poly: readonly Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as Pt;
    const b = poly[(i + 1) % poly.length] as Pt;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}

export function centroid(poly: readonly Pt[]): [number, number] {
  const n = Math.max(1, poly.length);
  return [poly.reduce((t, p) => t + p[0], 0) / n, poly.reduce((t, p) => t + p[1], 0) / n];
}

/** Vùng đàn từ đa giác: tâm + bán kính tương đương (spawn.around/radiusM của animal/1; CR-15). */
export function spawnFromPolygon(poly: readonly Pt[]): { around: [number, number]; radiusM: number } {
  const [x, z] = centroid(poly);
  return {
    around: [Math.round(x * 10) / 10, Math.round(z * 10) / 10],
    radiusM: Math.max(1, Math.round(Math.sqrt(area(poly) / Math.PI))),
  };
}
