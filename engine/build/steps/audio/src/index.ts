// Bước audio (T-0031; MOD-AST-13, PSC-AST-11, DTO-AST-05, ADR-037; PSC-CLI-02 bước 1). Bước node: export run(ctx) (IF-CLI-02).
// assets/audio/<id>.{wav,flac,ogg,mp3} (+ <id>.json) → audio/<id>.m4a + audio/<id>.audio.json (audio/1) + audio.json chỉ mục
// (clip và world.ambience đã chuẩn hoá) cho packager. Không có tệp nguồn → chỉ mục rỗng, bước vẫn đạt.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { AudioToolError, processAudio, type AudioSidecar } from '@gamestudio/audio';

import { type AmbienceItem, normalizeAmbience, planAudio, StepDataError } from './plan.js';

export { normalizeAmbience, planAudio, refId, SOURCE_EXT, StepDataError } from './plan.js';
export type { AmbienceItem, AudioPlanJob, AudioSourceConfig } from './plan.js';

/** Phần StepCtx (DTO-CLI-01) bước này dùng; không import @gamestudio/cli để bước độc lập với CLI. */
export interface AudioCtx {
  gameDir: string;
  inputs: { data: Record<string, unknown>; files: string[]; params: Record<string, unknown> };
  outDir: string;
  progress?: (pct: number, msg: string) => void;
}

/** Một clip trong chỉ mục audio.json; đường dẫn tương đối outDir của bước. */
export interface AudioIndexClip {
  id: string;
  kind: AudioSidecar['kind'];
  loop: boolean;
  loopPoints?: { startS: number; endS: number };
  durationS: number;
  file: string;
  sidecar: string;
}

/** audio.json (ngoài DTO, T-0031): chỉ mục để packager đóng gói và ghi manifest.audio. */
export interface AudioIndex {
  schema: 'audio-index/1';
  clips: AudioIndexClip[];
  ambience: AmbienceItem[];
}

type Check = { id: string; result: 'pass' | 'fail'; value?: number; limit?: number; message?: string };

export async function run(ctx: AudioCtx): Promise<{
  result: 'pass' | 'fail';
  metrics: Record<string, number>;
  checks: Check[];
  warnings: string[];
  artifacts: string[];
  summary: string;
}> {
  const ambience = normalizeAmbience(ctx.inputs.data['/world.json/ambience']);
  const configs: Record<string, unknown> = {};
  for (const f of ctx.inputs.files) {
    const m = /^assets\/audio\/([^/]+)\.json$/.exec(f);
    if (!m?.[1]) continue;
    try {
      configs[m[1]] = JSON.parse(readFileSync(join(ctx.gameDir, f), 'utf8')) as unknown;
    } catch (e) {
      throw new StepDataError(`audio: ${f} không phải JSON hợp lệ: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const jobs = planAudio(ctx.inputs.files, configs, ambience);
  const outAudio = join(ctx.outDir, 'audio');
  mkdirSync(outAudio, { recursive: true });

  const clips: AudioIndexClip[] = [];
  const checks: Check[] = [];
  let bytes = 0;
  for (const [i, j] of jobs.entries()) {
    ctx.progress?.(Math.round((i / Math.max(1, jobs.length)) * 100), `mã hoá ${j.id}`);
    const r = await processAudio({
      id: j.id,
      kind: j.kind,
      input: join(ctx.gameDir, j.source),
      outDir: outAudio,
      loop: j.loop,
      tags: j.tags,
      ...(j.loopRange ? { loopRange: j.loopRange } : {}),
      ...(j.surface !== undefined ? { surface: j.surface } : {}),
    }).catch((e: unknown) => {
      // AudioToolError mang mã 5 (thiếu ffmpeg) hoặc 6 (ffmpeg lỗi); bộ điều phối đọc exitCode.
      if (e instanceof AudioToolError) throw Object.assign(new Error(e.message), { exitCode: e.code });
      throw new StepDataError(`audio: ${j.source}: ${e instanceof Error ? e.message : String(e)}`);
    });
    bytes += r.bytes;
    for (const c of r.checks) {
      const ch: Check = { id: `${j.id}.${c.id}`, result: c.ok ? 'pass' : 'fail' };
      if (typeof c.value === 'number') ch.value = c.value;
      else ch.message = c.value;
      if (typeof c.limit === 'number') ch.limit = c.limit;
      checks.push(ch);
    }
    const s = r.sidecar;
    const clip: AudioIndexClip = {
      id: j.id,
      kind: s.kind,
      loop: s.loop,
      durationS: s.durationS,
      file: `audio/${s.files.aac}`,
      sidecar: `audio/${j.id}.audio.json`,
    };
    if (s.loopPoints) clip.loopPoints = s.loopPoints;
    clips.push(clip);
  }

  const index: AudioIndex = { schema: 'audio-index/1', clips, ambience };
  writeFileSync(join(ctx.outDir, 'audio.json'), `${JSON.stringify(index, null, 2)}\n`);
  ctx.progress?.(100, 'xong');
  const failed = checks.filter((c) => c.result === 'fail');
  return {
    result: failed.length > 0 ? 'fail' : 'pass',
    metrics: { clips: clips.length, ambience: ambience.length, bytes },
    checks,
    warnings: failed.map((c) => `audio: kiểm ${c.id} không đạt`),
    artifacts: ['audio.json'],
    summary: `audio: ${clips.length} clip, ${ambience.length} mục âm nền`,
  };
}
