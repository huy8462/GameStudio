// T-0038 (MOD-QA-02 baseline.ts, MOD-QA-05; ALG-QA-02; FR-QA-05, 09; QT-04-05; TST-QA-01): visual regression qua player.
// Góc: games/<id>/qa/views.json [{id, pos, yaw, pitch}], không có thì 4 hướng quanh spawn (cao +1,7 m, cúi 8°).
// Baseline: games/<id>/qa/baseline/<góc>.png + baseline.json {views: {id: {sha256, acceptedBy, at, reason}}}; chỉ đổi bằng
// accept (FR-QA-09: ghi người xác nhận và lý do). Kết quả: build/qa/visual/{<góc>.png, <góc>.diff.png, report.json}.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { captureViews, type View } from './capture.js';
import { compare, DIFF_MAX, SSIM_MIN } from './compare.js';
import { decodePng, encodePng } from './png.js';

export interface VisualViewResult {
  id: string;
  status: 'pass' | 'fail' | 'new';
  ssim?: number;
  diffRatio?: number;
}

export interface VisualReport {
  schema: 'qa-visual/1';
  result: 'pass' | 'fail' | 'warn';
  thresholds: { ssimMin: number; diffMax: number };
  views: VisualViewResult[];
  /** 2–4 góc khác nhất (FR-QA-05). */
  worst: string[];
  accepted: string[];
}

interface BaselineDoc {
  views: Record<string, { sha256: string; acceptedBy: string; at: string; reason: string }>;
}

export function defaultViews(spawn: [number, number, number]): View[] {
  const [x, y, z] = spawn;
  return [0, 90, 180, 270].map((yaw) => ({
    id: `spawn-${yaw}`,
    pos: [x, y + 1.7, z] as [number, number, number],
    yaw,
    pitch: 8,
  }));
}

export function readViews(gameDir: string, packDir: string): View[] {
  const p = join(gameDir, 'qa/views.json');
  if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8')) as View[];
  const m = JSON.parse(readFileSync(join(packDir, 'manifest.json'), 'utf8')) as {
    spawn: { pos: [number, number, number] };
  };
  return defaultViews(m.spawn.pos);
}

/** Từ ảnh chụp và baseline → báo cáo; accept: id góc (hoặc 'all') được ghi thành baseline mới. */
export function evaluateShots(
  gameDir: string,
  outDir: string,
  shots: ReadonlyMap<string, Buffer>,
  accept: { ids: readonly string[] | 'all'; by: string; reason: string; at: string } | undefined,
): VisualReport {
  const baseDir = join(gameDir, 'qa/baseline');
  const docPath = join(baseDir, 'baseline.json');
  const doc: BaselineDoc = existsSync(docPath)
    ? (JSON.parse(readFileSync(docPath, 'utf8')) as BaselineDoc)
    : { views: {} };
  mkdirSync(outDir, { recursive: true });
  const views: VisualViewResult[] = [];
  const accepted: string[] = [];
  for (const [id, png] of [...shots].sort(([a], [b]) => (a < b ? -1 : 1))) {
    writeFileSync(join(outDir, `${id}.png`), png);
    const bPath = join(baseDir, `${id}.png`);
    if (accept && (accept.ids === 'all' || accept.ids.includes(id))) {
      if (!accept.reason.trim()) throw new Error('accept-baseline cần lý do (FR-QA-09)');
      mkdirSync(baseDir, { recursive: true });
      writeFileSync(bPath, png);
      doc.views[id] = {
        sha256: createHash('sha256').update(png).digest('hex'),
        acceptedBy: accept.by,
        at: accept.at,
        reason: accept.reason,
      };
      accepted.push(id);
    }
    if (!existsSync(bPath)) {
      views.push({ id, status: 'new' });
      continue;
    }
    const r = compare(decodePng(readFileSync(bPath)), decodePng(png));
    if (r.differs) writeFileSync(join(outDir, `${id}.diff.png`), encodePng(r.diff));
    views.push({
      id,
      status: r.differs ? 'fail' : 'pass',
      ssim: Math.round(r.ssim * 10000) / 10000,
      diffRatio: Math.round(r.diffRatio * 100000) / 100000,
    });
  }
  if (accepted.length > 0) writeFileSync(docPath, `${JSON.stringify(doc, null, 2)}\n`);
  const scored = views.filter((v) => v.ssim !== undefined).sort((a, b) => (a.ssim ?? 1) - (b.ssim ?? 1));
  const worst = scored
    .filter((v) => v.status === 'fail')
    .slice(0, 4)
    .map((v) => v.id);
  const report: VisualReport = {
    schema: 'qa-visual/1',
    result: views.some((v) => v.status === 'fail') ? 'fail' : views.some((v) => v.status === 'new') ? 'warn' : 'pass',
    thresholds: { ssimMin: SSIM_MIN, diffMax: DIFF_MAX },
    views,
    worst: worst.length > 0 ? worst : scored.slice(0, 2).map((v) => v.id),
    accepted,
  };
  writeFileSync(join(outDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  return report;
}

export async function runVisual(o: {
  gameDir: string;
  playerDir: string;
  packDir: string;
  outDir: string;
  tier?: string;
  accept?: { ids: readonly string[] | 'all'; by: string; reason: string; at: string };
}): Promise<VisualReport> {
  const views = readViews(o.gameDir, o.packDir);
  const shots = await captureViews(o.playerDir, o.packDir, views, o.tier ? { tier: o.tier } : {});
  return evaluateShots(o.gameDir, o.outDir, shots, o.accept);
}
