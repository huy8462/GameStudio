// T-0038 (MOD-QA-02 compare.ts; ALG-QA-02; FR-QA-05; CFG-QA-01 ngưỡng: SSIM < 0,98 hoặc > 0,5 % pixel khác → khác).
// SSIM trên độ sáng (Rec. 601) theo khối 8×8 không chồng, trung bình các khối; pixel khác khi chênh kênh lớn nhất > 25
// (≈ 0,1, như ngưỡng mặc định của pixelmatch). Ảnh diff: pixel khác tô đỏ trên nền xám mờ của ảnh mới.
import type { Rgba } from './png.js';

export const SSIM_MIN = 0.98;
export const DIFF_MAX = 0.005;
const PIXEL_T = 25;

export interface CompareResult {
  ssim: number;
  diffRatio: number;
  differs: boolean;
  diff: Rgba;
}

const luma = (d: Uint8Array, i: number): number =>
  0.299 * (d[i] ?? 0) + 0.587 * (d[i + 1] ?? 0) + 0.114 * (d[i + 2] ?? 0);

export function ssim(a: Rgba, b: Rgba, block = 8): number {
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  let sum = 0;
  let n = 0;
  for (let by = 0; by + block <= a.height; by += block) {
    for (let bx = 0; bx + block <= a.width; bx += block) {
      let ma = 0;
      let mb = 0;
      for (let y = by; y < by + block; y++)
        for (let x = bx; x < bx + block; x++) {
          const i = (y * a.width + x) * 4;
          ma += luma(a.data, i);
          mb += luma(b.data, i);
        }
      const k = block * block;
      ma /= k;
      mb /= k;
      let va = 0;
      let vb = 0;
      let cov = 0;
      for (let y = by; y < by + block; y++)
        for (let x = bx; x < bx + block; x++) {
          const i = (y * a.width + x) * 4;
          const da = luma(a.data, i) - ma;
          const db = luma(b.data, i) - mb;
          va += da * da;
          vb += db * db;
          cov += da * db;
        }
      va /= k - 1;
      vb /= k - 1;
      cov /= k - 1;
      sum += ((2 * ma * mb + c1) * (2 * cov + c2)) / ((ma * ma + mb * mb + c1) * (va + vb + c2));
      n++;
    }
  }
  return n > 0 ? sum / n : 1;
}

export function compare(base: Rgba, cur: Rgba): CompareResult {
  if (base.width !== cur.width || base.height !== cur.height)
    throw new Error(`kích thước khác: baseline ${base.width}×${base.height}, ảnh mới ${cur.width}×${cur.height}`);
  const diff = new Uint8Array(cur.data.length);
  let bad = 0;
  for (let i = 0; i < cur.data.length; i += 4) {
    const d = Math.max(
      Math.abs((base.data[i] ?? 0) - (cur.data[i] ?? 0)),
      Math.abs((base.data[i + 1] ?? 0) - (cur.data[i + 1] ?? 0)),
      Math.abs((base.data[i + 2] ?? 0) - (cur.data[i + 2] ?? 0)),
    );
    const g = Math.round(luma(cur.data, i) * 0.3 + 170);
    if (d > PIXEL_T) {
      bad++;
      diff.set([255, 0, 0, 255], i);
    } else diff.set([g, g, g, 255], i);
  }
  const diffRatio = bad / (cur.width * cur.height);
  const s = ssim(base, cur);
  return {
    ssim: s,
    diffRatio,
    differs: s < SSIM_MIN || diffRatio > DIFF_MAX,
    diff: { width: cur.width, height: cur.height, data: diff },
  };
}
