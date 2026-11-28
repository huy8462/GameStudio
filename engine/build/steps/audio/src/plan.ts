// T-0031 (MOD-AST-13 ambience.ts, PSC-AST-11, DTO-AST-05; DDD-02 DTO-WLD-01 ambience): phần thuần của bước audio.
// Từ danh sách tệp assets/audio/* và world.ambience ra danh sách việc mã hoá và mục âm nền đã chuẩn hoá.
import type { AudioKind } from '@gamestudio/audio';

export const SOURCE_EXT = ['wav', 'flac', 'ogg', 'mp3'] as const;
const KINDS: readonly AudioKind[] = ['sfx', 'ambience', 'music', 'voice'];
const ID_RE = /^[a-z0-9][a-z0-9_-]*$/;

/** assets/audio/<id>.json (tuỳ chọn): ghi đè loại, vòng lặp, đoạn lặp trong nguồn, tag, bề mặt. */
export interface AudioSourceConfig {
  kind?: AudioKind;
  loop?: boolean;
  loopPoints?: { startS: number; endS: number };
  tags?: string[];
  surface?: string;
}

export interface AudioPlanJob {
  id: string;
  /** Tương đối thư mục game. */
  source: string;
  kind: AudioKind;
  loop: boolean;
  loopRange?: { startS: number; endS: number };
  tags: string[];
  surface?: string;
}

/** world.ambience[] (PSC-AST-11): {regionId|zoneId, todIds[], ref, volume}; ref đã quy về id âm thanh. */
export interface AmbienceItem {
  zoneId?: string;
  regionId?: string;
  todIds: string[];
  ref: string;
  volume: number;
}

/** Lỗi dữ liệu (thoát 4, SRS-04 §7.2). */
export class StepDataError extends Error {
  readonly exitCode = 4;
}

/** "gio", "audio/gio", "assets/audio/gio.wav", "gio.m4a" → "gio". */
export function refId(ref: string): string {
  const base = ref.replace(/\\/g, '/').split('/').pop() ?? '';
  return base.replace(/\.(wav|flac|ogg|mp3|m4a|json)$/i, '').replace(/\.audio$/, '');
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Chuẩn hoá world.ambience; sai dạng → StepDataError kèm chỉ số phần tử. */
export function normalizeAmbience(raw: unknown): AmbienceItem[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new StepDataError('audio: world.ambience phải là mảng');
  return raw.map((a: unknown, i) => {
    const at = `world.ambience[${i}]`;
    if (!isObj(a)) throw new StepDataError(`audio: ${at} phải là object`);
    const zoneId = typeof a['zoneId'] === 'string' ? a['zoneId'] : undefined;
    const regionId = typeof a['regionId'] === 'string' ? a['regionId'] : undefined;
    if ((zoneId === undefined) === (regionId === undefined))
      throw new StepDataError(`audio: ${at} cần đúng một trong zoneId, regionId`);
    if (typeof a['ref'] !== 'string' || refId(a['ref']) === '') throw new StepDataError(`audio: ${at}.ref thiếu`);
    const vol = a['volume'] ?? 1;
    if (typeof vol !== 'number' || !(vol >= 0 && vol <= 1)) throw new StepDataError(`audio: ${at}.volume ngoài [0; 1]`);
    const tod = a['todIds'] ?? [];
    if (!Array.isArray(tod) || tod.some((t) => typeof t !== 'string'))
      throw new StepDataError(`audio: ${at}.todIds phải là mảng chuỗi`);
    const item: AmbienceItem = { todIds: [...(tod as string[])].sort(), ref: refId(a['ref']), volume: vol };
    if (zoneId !== undefined) item.zoneId = zoneId;
    if (regionId !== undefined) item.regionId = regionId;
    return item;
  });
}

function checkConfig(id: string, c: unknown): AudioSourceConfig {
  const at = `assets/audio/${id}.json`;
  if (!isObj(c)) throw new StepDataError(`audio: ${at} phải là object`);
  if (c['kind'] !== undefined && !KINDS.includes(c['kind'] as AudioKind))
    throw new StepDataError(`audio: ${at}.kind phải là ${KINDS.join('|')}`);
  if (c['loop'] !== undefined && typeof c['loop'] !== 'boolean')
    throw new StepDataError(`audio: ${at}.loop phải là boolean`);
  const lp = c['loopPoints'];
  if (lp !== undefined) {
    const ok =
      isObj(lp) &&
      typeof lp['startS'] === 'number' &&
      typeof lp['endS'] === 'number' &&
      lp['startS'] >= 0 &&
      lp['endS'] > lp['startS'];
    if (!ok) throw new StepDataError(`audio: ${at}.loopPoints cần {startS ≥ 0, endS > startS}`);
  }
  return c as AudioSourceConfig;
}

/**
 * Lập việc: mỗi tệp nguồn một id (tên tệp bỏ đuôi). Mặc định: id được world.ambience dùng → ambience lặp, còn lại sfx
 * không lặp; <id>.json ghi đè. Trùng id, id sai mẫu, ambience trỏ id không có nguồn → StepDataError.
 */
export function planAudio(
  files: readonly string[],
  configs: Readonly<Record<string, unknown>>,
  ambience: readonly AmbienceItem[],
): AudioPlanJob[] {
  const used = new Set(ambience.map((a) => a.ref));
  const seen = new Map<string, string>();
  const jobs: AudioPlanJob[] = [];
  for (const f of [...files].sort()) {
    const m = /^assets\/audio\/([^/]+)\.([a-z0-9]+)$/i.exec(f);
    const ext = (m?.[2] ?? '').toLowerCase();
    if (!m?.[1] || !(SOURCE_EXT as readonly string[]).includes(ext)) continue;
    const id = m[1];
    if (!ID_RE.test(id)) throw new StepDataError(`audio: tên tệp '${f}' không hợp lệ (cần ${ID_RE.source})`);
    const prev = seen.get(id);
    if (prev !== undefined) throw new StepDataError(`audio: id '${id}' trùng ở '${prev}' và '${f}'`);
    seen.set(id, f);
    const cfg = configs[id] === undefined ? {} : checkConfig(id, configs[id]);
    const amb = used.has(id);
    const kind = cfg.kind ?? (amb ? 'ambience' : 'sfx');
    const job: AudioPlanJob = {
      id,
      source: f,
      kind,
      loop: cfg.loop ?? (kind === 'ambience' || kind === 'music'),
      tags: [...new Set(cfg.tags ?? [])],
    };
    if (cfg.loopPoints) job.loopRange = { startS: cfg.loopPoints.startS, endS: cfg.loopPoints.endS };
    if (cfg.surface !== undefined) job.surface = cfg.surface;
    jobs.push(job);
  }
  for (const a of ambience) {
    if (!seen.has(a.ref))
      throw new StepDataError(`audio: world.ambience trỏ '${a.ref}' nhưng không có assets/audio/${a.ref}.*`);
  }
  return jobs;
}
