// T-0057 (FR-CHR-13, 15, 16, 21; DTO-CHR-02, SCH-CHR-02): NPC của zone (data/entities/npc/*.json, npc/1, nhà trong đa giác
// zone): kiểm mô hình họ nguoi (registry + provenance), chép glb, ghép clip/tốc độ chuẩn/phần màu, lịch trình sắp theo giờ.
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { checkAssets, readRegistry, resolveRef } from '@gamestudio/asset-import';
import { validate } from '@gamestudio/schema';
import { pointInPolygon } from '@gamestudio/step-water';

export interface Npc {
  id: string;
  name: string;
  role?: string;
  model?: string;
  colors?: Record<string, string>;
  scale?: number;
  home?: [number, number];
  yaw?: number;
  speed?: { walk: number; run: number };
  dialogue?: string;
  interactable?: boolean;
  lookAtPlayer?: boolean;
  schedule?: { from: number; to: number; behavior: string }[];
}

export class NpcDataError extends Error {
  readonly exitCode = 4;
}

export function packNpcs(
  gameDir: string,
  files: readonly string[],
  poly: [number, number][],
  outDir: string,
): Record<string, unknown>[] {
  const npcs: Npc[] = [];
  for (const f of files.filter((x) => x.startsWith('data/entities/npc/') && x.endsWith('.json')).sort()) {
    const n = JSON.parse(readFileSync(join(gameDir, f), 'utf8')) as Npc;
    const errs = validate('npc', n);
    if (errs.length > 0)
      throw new NpcDataError(`animals: ${f} sai schema npc/1: ${errs[0]?.instancePath} ${errs[0]?.message}`);
    // Bản nháp intake (chưa có mô hình/nhà) bị bỏ qua.
    if (n.model && n.home && pointInPolygon(n.home[0], n.home[1], poly)) npcs.push(n);
  }
  if (npcs.length === 0) return [];
  const assetsDir = join(gameDir, 'assets');
  const refs = [...new Set(npcs.map((n) => (n.model ?? '').replace(/^asset:/, '')))].sort();
  const bad = checkAssets(assetsDir, { refs }).checks.filter((c) => c.result === 'fail');
  if (bad.length > 0)
    throw new NpcDataError(
      `animals: mô hình NPC thiếu provenance hợp lệ: ${bad.map((c) => `${c.id} (${c.message})`).join('; ')}`,
    );
  const reg = readRegistry(assetsDir);
  return npcs.map((n) => {
    const ref = (n.model ?? '').replace(/^asset:/, '');
    const rec = resolveRef(reg, ref);
    if (!rec?.animation || rec.animation.family !== 'nguoi')
      throw new NpcDataError(`animals: NPC ${n.id}: mô hình ${ref} không phải họ nguoi có khung xương`);
    const dst = `assets/${ref}/lod0.glb`;
    mkdirSync(dirname(join(outDir, 'animals', dst)), { recursive: true });
    copyFileSync(join(assetsDir, rec.files.lod0), join(outDir, 'animals', dst));
    return {
      id: n.id,
      name: n.name,
      ...(n.role ? { role: n.role } : {}),
      family: 'nguoi',
      model: dst,
      clips: rec.animation.clips,
      baseSpeed: rec.animation.baseSpeed,
      parts: rec.animation.parts ?? [],
      speed: n.speed ?? rec.animation.baseSpeed,
      scale: n.scale ?? 1,
      colors: n.colors ?? {},
      home: n.home,
      yaw: n.yaw ?? 0,
      dialogue: n.dialogue ?? null,
      interactable: n.interactable ?? n.dialogue !== undefined,
      lookAtPlayer: n.lookAtPlayer ?? true,
      schedule: [...(n.schedule ?? [])].sort((a, b) => a.from - b.from),
    };
  });
}
