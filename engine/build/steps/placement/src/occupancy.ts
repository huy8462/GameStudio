// T-0045 (PSC-WLD-12 OccupancyGrid; FR-WLD-26): lưới chiếm chỗ ô `cell` m, khoá theo "cx,cz" (thưa, không giới hạn vùng).
// Đối tượng đặt tay và đối tượng theo luật đã đặt đánh dấu hình tròn bán kính chiếm chỗ; regions no_place đánh dấu đa giác.

export class Occupancy {
  private readonly cells = new Set<string>();
  constructor(readonly cell: number) {}

  private key(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  markCircle(x: number, z: number, r: number): void {
    const c = this.cell;
    for (let cx = Math.floor((x - r) / c); cx <= Math.floor((x + r) / c); cx++)
      for (let cz = Math.floor((z - r) / c); cz <= Math.floor((z + r) / c); cz++) {
        const px = (cx + 0.5) * c - x;
        const pz = (cz + 0.5) * c - z;
        if (px * px + pz * pz <= (r + c * 0.5) ** 2) this.cells.add(this.key(cx, cz));
      }
  }

  markPolygon(poly: readonly [number, number][]): void {
    const c = this.cell;
    const xs = poly.map((p) => p[0]);
    const zs = poly.map((p) => p[1]);
    for (let cx = Math.floor(Math.min(...xs) / c); cx <= Math.floor(Math.max(...xs) / c); cx++)
      for (let cz = Math.floor(Math.min(...zs) / c); cz <= Math.floor(Math.max(...zs) / c); cz++)
        if (inside((cx + 0.5) * c, (cz + 0.5) * c, poly)) this.cells.add(this.key(cx, cz));
  }

  blocked(x: number, z: number, r: number): boolean {
    const c = this.cell;
    for (let cx = Math.floor((x - r) / c); cx <= Math.floor((x + r) / c); cx++)
      for (let cz = Math.floor((z - r) / c); cz <= Math.floor((z + r) / c); cz++) {
        if (!this.cells.has(this.key(cx, cz))) continue;
        const px = (cx + 0.5) * c - x;
        const pz = (cz + 0.5) * c - z;
        if (px * px + pz * pz <= (r + c * 0.5) ** 2) return true;
      }
    return false;
  }

  get size(): number {
    return this.cells.size;
  }
}

function inside(x: number, z: number, poly: readonly [number, number][]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i] as [number, number];
    const [xj, zj] = poly[j] as [number, number];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
