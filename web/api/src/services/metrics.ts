// Thời gian phản hồi API P95 trong 1 giờ (FR-WEB-48, 51; PSC-WEB-17 apiP95Ms). Bộ đệm vòng trong tiến trình. T-0078.
const MAX = 20_000;

export class Latency {
  private readonly at = new Float64Array(MAX);
  private readonly ms = new Float64Array(MAX);
  private n = 0;
  private i = 0;

  record(atMs: number, durMs: number): void {
    this.at[this.i] = atMs;
    this.ms[this.i] = durMs;
    this.i = (this.i + 1) % MAX;
    this.n = Math.min(MAX, this.n + 1);
  }

  p95(nowMs: number, windowMs = 3600_000): number | null {
    const v: number[] = [];
    for (let k = 0; k < this.n; k++) if (nowMs - (this.at[k] ?? 0) <= windowMs) v.push(this.ms[k] ?? 0);
    if (v.length === 0) return null;
    v.sort((a, b) => a - b);
    return Math.round(v[Math.min(v.length - 1, Math.ceil(v.length * 0.95) - 1)] ?? 0);
  }
}
