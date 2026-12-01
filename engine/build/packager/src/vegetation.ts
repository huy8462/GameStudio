// T-0035 (PSC-CLI-02 bước 1 "instances veg", 3 instancing; MOD-WLD-15 dữ liệu cho VegetationSystem): chép cây (glb LOD0/1,
// atlas impostor PNG) vào trees/<id>/ và trả mục manifest.vegetation.trees. Cây không nằm trong parts của zone (ZoneStreamer
// dựng mọi glb trong parts thành cảnh); VegetationSystem tự tải theo manifest. Instance theo zone: zones/<z>/vegetation/.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { put } from './io.js';
import type { FileRef, TreeEntry } from './manifest.js';

export type { TreeEntry } from './manifest.js';

interface TreesIndex {
  trees: { id: string; dir: string; heightM: number; crownRadiusM: number; impostor?: TreeEntry['impostorInfo'] }[];
}

export function packTrees(treesDir: string | undefined, outDir: string, used: ReadonlySet<string>): TreeEntry[] {
  if (!treesDir || !existsSync(join(treesDir, 'trees.json'))) return [];
  const idx = JSON.parse(readFileSync(join(treesDir, 'trees.json'), 'utf8')) as TreesIndex;
  return idx.trees
    .filter((t) => used.has(t.id))
    .map((t) => {
      const f = (name: string): FileRef =>
        put(outDir, `trees/${t.id}/${name}`, readFileSync(join(treesDir, t.dir, name)));
      const hasImp = existsSync(join(treesDir, t.dir, 'impostor.png'));
      return {
        id: t.id,
        heightM: t.heightM,
        crownRadiusM: t.crownRadiusM,
        lod0: f('lod0.glb'),
        lod1: f('lod1.glb'),
        ...(hasImp ? { impostor: f('impostor.png') } : {}),
        ...(t.impostor ? { impostorInfo: t.impostor } : {}),
      };
    });
}

/** Loài cây mà các zone dùng (đọc vegetation.json của từng zone). */
export function usedSpecies(vegDirs: readonly (string | undefined)[]): Set<string> {
  const s = new Set<string>();
  for (const d of vegDirs) {
    const p = d ? join(d, 'vegetation/vegetation.json') : '';
    if (!d || !existsSync(p)) continue;
    const doc = JSON.parse(readFileSync(p, 'utf8')) as { layers?: { species?: string[] }[] };
    for (const l of doc.layers ?? []) for (const id of l.species ?? []) s.add(id);
  }
  return s;
}

/** Tệp vegetation của zone (instances-*.bin + vegetation.json) — chép vào core. */
export function vegetationFiles(vegDir: string | undefined): string[] {
  const p = vegDir ? join(vegDir, 'vegetation/vegetation.json') : '';
  if (!vegDir || !existsSync(p)) return [];
  const doc = JSON.parse(readFileSync(p, 'utf8')) as { layers?: { file: string }[] };
  return ['vegetation/vegetation.json', ...(doc.layers ?? []).map((l) => `vegetation/${l.file}`)];
}

/** T-0045: tệp placement của zone (placement.json + glb/collider của asset) — chép vào core. */
export function placementFiles(placeDir: string | undefined): string[] {
  const p = placeDir ? join(placeDir, 'placement/placement.json') : '';
  if (!placeDir || !existsSync(p)) return [];
  const doc = JSON.parse(readFileSync(p, 'utf8')) as { assets?: Record<string, Record<string, string>> };
  const files = Object.values(doc.assets ?? {}).flatMap((f) => Object.values(f).map((rel) => `placement/${rel}`));
  return ['placement/placement.json', ...[...new Set(files)].sort()];
}

/** T-0047: tệp animals của zone (animals.json + glb mô hình) — chép vào core. */
export function animalFiles(dir: string | undefined): string[] {
  const p = dir ? join(dir, 'animals/animals.json') : '';
  if (!dir || !existsSync(p)) return [];
  const doc = JSON.parse(readFileSync(p, 'utf8')) as { animals?: { model: string }[] };
  return ['animals/animals.json', ...[...new Set((doc.animals ?? []).map((a) => `animals/${a.model}`))].sort()];
}

/** T-0050: lightmap của zone (lighting.json + lm-<mốc>.ktx2) — chép vào core để chuyển mốc không chờ tải. */
export function lightingFiles(dir: string | undefined): string[] {
  const p = dir ? join(dir, 'lighting/lighting.json') : '';
  if (!dir || !existsSync(p)) return [];
  const doc = JSON.parse(readFileSync(p, 'utf8')) as { stops?: { file: string }[] };
  return ['lighting/lighting.json', ...(doc.stops ?? []).map((s) => `lighting/${s.file}`)];
}
