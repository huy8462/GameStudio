// T-0038: PNG đọc/ghi, so ảnh (SSIM, tỉ lệ pixel), baseline + accept (FR-QA-05, 09; TST-QA-01). Không cần player.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { compare, ssim } from './compare.js';
import { decodePng, encodePng, type Rgba } from './png.js';
import { defaultViews, evaluateShots } from './run-visual.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'gs-qa-'));
  dirs.push(d);
  return d;
};

function img(w: number, h: number, f: (x: number, y: number) => [number, number, number]): Rgba {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = f(x, y);
      data.set([r, g, b, 255], (y * w + x) * 4);
    }
  return { width: w, height: h, data };
}

const sky = img(64, 32, (x, y) => [100 + y * 2, 140 + x, 200]);

describe('png', () => {
  it('ghi rồi đọc lại đúng từng byte', () => {
    expect(decodePng(encodePng(sky))).toEqual(sky);
  });
});

describe('compare', () => {
  it('ảnh giống → SSIM 1; vết nhỏ 1 % → khác (> 0,5 %)', () => {
    expect(ssim(sky, sky)).toBeCloseTo(1, 6);
    expect(compare(sky, sky)).toMatchObject({ differs: false, diffRatio: 0 });
    const spot = img(64, 32, (x, y) => (x < 4 && y < 5 ? [255, 0, 0] : [100 + y * 2, 140 + x, 200]));
    const r = compare(sky, spot);
    expect(r.diffRatio).toBeCloseTo(20 / 2048, 6);
    expect(r.differs).toBe(true);
    expect(() =>
      compare(
        sky,
        img(8, 8, () => [0, 0, 0]),
      ),
    ).toThrow();
  });
});

describe('baseline', () => {
  it('góc mới → warn; accept ghi baseline + người, lý do; lần sau pass; ảnh đổi → fail và có diff', () => {
    const g = tmp();
    const out = join(g, 'build/qa/visual');
    const shots = new Map([['spawn-0', encodePng(sky)]]);
    expect(evaluateShots(g, out, shots, undefined).result).toBe('warn');
    expect(() => evaluateShots(g, out, shots, { ids: 'all', by: 'Huy', reason: ' ', at: 't' })).toThrow(/lý do/);
    const acc = evaluateShots(g, out, shots, {
      ids: ['spawn-0'],
      by: 'Huy',
      reason: 'baseline đầu E3',
      at: '2026-11-29',
    });
    expect(acc.accepted).toEqual(['spawn-0']);
    expect(JSON.parse(readFileSync(join(g, 'qa/baseline/baseline.json'), 'utf8'))).toMatchObject({
      views: { 'spawn-0': { acceptedBy: 'Huy', reason: 'baseline đầu E3' } },
    });
    expect(evaluateShots(g, out, shots, undefined).result).toBe('pass');
    const changed = new Map([['spawn-0', encodePng(img(64, 32, () => [10, 80, 30]))]]);
    const r = evaluateShots(g, out, changed, undefined);
    expect(r).toMatchObject({ result: 'fail', worst: ['spawn-0'] });
    expect(readFileSync(join(out, 'spawn-0.diff.png')).length).toBeGreaterThan(0);
    expect(defaultViews([1, 2, 3]).map((v) => v.id)).toEqual(['spawn-0', 'spawn-90', 'spawn-180', 'spawn-270']);
  });
});
