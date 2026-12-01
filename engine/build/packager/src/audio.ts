// T-0031 (MOD-CLI-04, PSC-CLI-02 bước 1, 7; PSC-AST-11 ambience; ADR-037): đóng gói âm thanh từ chỉ mục audio.json của
// bước audio. Clip âm nền của zone xuất phát vào core zone đó; clip âm nền của zone khác vào full của zone đó; còn lại vào
// full zone xuất phát. manifest.audio.ambience (ngoài DTO-RTM-01, chờ CR) mang zone, mốc, âm lượng, loopPoints, FileRef.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { put } from './io.js';
import { boundsOf, centroid, type FileRef, inBounds, type WorldLike } from './manifest.js';

export interface LoopPoints {
  startS: number;
  endS: number;
}

export interface AmbienceEntry {
  zone: string;
  todIds: string[];
  ref: string;
  volume: number;
  loop: boolean;
  loopPoints?: LoopPoints;
  durationS: number;
  file: FileRef;
  sidecar: FileRef;
}

interface IndexClip {
  id: string;
  loop: boolean;
  loopPoints?: LoopPoints;
  durationS: number;
  file: string;
  sidecar: string;
}

interface IndexAmbience {
  zoneId?: string;
  regionId?: string;
  todIds: string[];
  ref: string;
  volume: number;
}

export interface PackedAudio {
  ambience: AmbienceEntry[];
  /** Tệp thêm vào parts của từng zone (mọi tier như nhau). */
  byZone: Map<string, { core: FileRef[]; full: FileRef[] }>;
  warnings: string[];
  clips: number;
  /** T-0059 (FR-AST-21, 22): clip không phải âm nền (hiệu ứng) theo id → đường dẫn M4A, nạp lúc cần. */
  sfx: Record<string, string>;
}

/** Zone của một mục âm nền: zoneId, hoặc zone chứa trọng tâm vùng regionId. */
export function ambienceZone(a: { zoneId?: string; regionId?: string }, world: WorldLike): string | undefined {
  const zones = world.zones ?? [];
  if (a.zoneId !== undefined) return zones.some((z) => z.id === a.zoneId) ? a.zoneId : undefined;
  const r = (world.regions ?? []).find((rr) => rr.id === a.regionId);
  if (!r?.polygon || r.polygon.length === 0) return undefined;
  const [x, z] = centroid(r.polygon);
  return zones.find((zz) => inBounds(boundsOf(zz.polygon), x, z))?.id;
}

export function packAudio(
  audioDir: string | undefined,
  outDir: string,
  world: WorldLike,
  startZone: string,
): PackedAudio {
  const out: PackedAudio = { ambience: [], byZone: new Map(), warnings: [], clips: 0, sfx: {} };
  if (!audioDir || !existsSync(join(audioDir, 'audio.json'))) return out;
  const index = JSON.parse(readFileSync(join(audioDir, 'audio.json'), 'utf8')) as {
    clips?: IndexClip[];
    ambience?: IndexAmbience[];
  };
  const clips = new Map((index.clips ?? []).map((c) => [c.id, c]));

  // Gán zone cho từng mục âm nền trước để biết clip nào thuộc core zone xuất phát.
  const resolved: (IndexAmbience & { zone: string })[] = [];
  for (const a of index.ambience ?? []) {
    const zone = ambienceZone(a, world);
    if (zone === undefined)
      out.warnings.push(`audio: âm nền '${a.ref}' không thuộc zone nào (${a.zoneId ?? a.regionId})`);
    else if (!clips.has(a.ref)) out.warnings.push(`audio: âm nền trỏ '${a.ref}' không có trong audio.json`);
    else resolved.push({ ...a, zone });
  }
  const home = new Map<string, { zone: string; core: boolean }>();
  for (const a of resolved) {
    const core = a.zone === startZone;
    const cur = home.get(a.ref);
    if (!cur || (core && !cur.core) || (!cur.core && !core && a.zone < cur.zone))
      home.set(a.ref, { zone: a.zone, core });
  }

  const refs = new Map<string, { file: FileRef; sidecar: FileRef }>();
  for (const id of [...clips.keys()].sort()) {
    const c = clips.get(id) as IndexClip;
    const file = put(outDir, `audio/${id}.m4a`, readFileSync(join(audioDir, c.file)));
    const sidecar = put(outDir, `audio/${id}.audio.json`, readFileSync(join(audioDir, c.sidecar)));
    refs.set(id, { file, sidecar });
    const h = home.get(id) ?? { zone: startZone, core: false };
    let part = out.byZone.get(h.zone);
    if (!part) out.byZone.set(h.zone, (part = { core: [], full: [] }));
    (h.core ? part.core : part.full).push(file, sidecar);
    if (!home.has(id)) out.sfx[id] = file.path;
    out.clips++;
  }

  for (const a of resolved) {
    const c = clips.get(a.ref) as IndexClip;
    const r = refs.get(a.ref) as { file: FileRef; sidecar: FileRef };
    const e: AmbienceEntry = {
      zone: a.zone,
      todIds: [...a.todIds].sort(),
      ref: a.ref,
      volume: a.volume,
      loop: c.loop,
      durationS: c.durationS,
      file: r.file,
      sidecar: r.sidecar,
    };
    if (c.loopPoints) e.loopPoints = { startS: c.loopPoints.startS, endS: c.loopPoints.endS };
    out.ambience.push(e);
  }
  const key = (e: AmbienceEntry): string => `${e.zone}\u0000${e.ref}\u0000${e.todIds.join(',')}`;
  out.ambience.sort((x, y) => (key(x) < key(y) ? -1 : key(x) > key(y) ? 1 : 0));
  return out;
}
