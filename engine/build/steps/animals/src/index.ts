// T-0047 (FR-CHR-24, 25; DTO-CHR-03, SCH-CHR-03; FR-AST-29). Bước animals theo zone: đọc data/entities/animals/*.json (kiểm
// animal/1), giữ loài có spawn.around trong đa giác zone, kiểm provenance mô hình (asset check), chép glb, ghép thông tin clip
// + tốc độ chuẩn từ registry (asset.animation). Thêm loài trong họ có sẵn chỉ bằng JSON + mô hình (AC-05-02).
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { checkAssets, readRegistry, resolveRef } from '@gamestudio/asset-import';
import { validate } from '@gamestudio/schema';
import { pointInPolygon } from '@gamestudio/step-water';

import { packNpcs } from './npcs.js';

export interface AnimalsCtx {
  zone: string | null;
  gameDir: string;
  inputs: { data: Record<string, unknown>; files: string[]; params: Record<string, unknown> };
  outDir: string;
  progress?: (pct: number, msg: string) => void;
}

export class StepDataError extends Error {
  readonly exitCode = 4;
}

interface Animal {
  id: string;
  species: string;
  family: string;
  model?: string;
  colors?: Record<string, string>;
  scale?: number;
  behavior?: string;
  speed?: { walk: number; run: number };
  spawn?: { count: number; around: [number, number]; radiusM?: number };
  fleeRadius?: number;
  temperament?: string;
  herd?: boolean;
  minDepth?: number;
  sounds?: Record<string, string[]>;
  nightChase?: Record<string, unknown>;
}

function zonePolygon(ctx: AnimalsCtx): [number, number][] {
  type Z = { id?: unknown; polygon?: unknown };
  const z = Object.entries(ctx.inputs.data)
    .filter(([k]) => k.startsWith('/world.json/zones'))
    .flatMap(([, v]) => (Array.isArray(v) ? (v as Z[]) : [v as Z]))
    .find((x) => typeof x === 'object' && x !== null && x.id === ctx.zone);
  if (!z || !Array.isArray(z.polygon)) throw new StepDataError(`animals: không có zone '${ctx.zone ?? ''}'`);
  return z.polygon as [number, number][];
}

export function run(ctx: AnimalsCtx): { metrics: Record<string, number>; warnings: string[]; summary: string } {
  const poly = zonePolygon(ctx);
  const files = ctx.inputs.files.filter((f) => f.startsWith('data/entities/animals/')).sort();
  const animals: Animal[] = [];
  const skipped: string[] = [];
  for (const f of files) {
    const a = JSON.parse(readFileSync(join(ctx.gameDir, f), 'utf8')) as Animal;
    const errs = validate('animal', a);
    if (errs.length > 0)
      throw new StepDataError(`animals: ${f} sai schema: ${errs[0]?.instancePath} ${errs[0]?.message}`);
    const at = a.spawn?.around ?? [0, 0];
    if (!a.model) {
      skipped.push(a.id);
      continue;
    }
    if (a.spawn && a.spawn.count > 0 && pointInPolygon(at[0], at[1], poly)) animals.push(a);
  }
  const assetsDir = join(ctx.gameDir, 'assets');
  const refs = [...new Set(animals.map((a) => (a.model ?? '').replace(/^asset:/, '')))].sort();
  const bad = checkAssets(assetsDir, { refs }).checks.filter((c) => c.result === 'fail');
  if (bad.length > 0)
    throw new StepDataError(
      `animals: mô hình thiếu provenance hợp lệ: ${bad.map((c) => `${c.id} (${c.message})`).join('; ')}`,
    );
  const reg = readRegistry(assetsDir);
  const warnings: string[] = skipped.map((id) => `loài ${id} chưa có mô hình (model): bỏ qua`);
  const out = animals.map((a) => {
    const ref = (a.model ?? '').replace(/^asset:/, '');
    const rec = resolveRef(reg, ref);
    if (!rec?.animation)
      throw new StepDataError(`animals: ${a.id}: mô hình ${ref} không có khung xương/clip (sinh-vat)`);
    if (rec.animation.family !== a.family)
      throw new StepDataError(`animals: ${a.id}: họ ${a.family} khác họ mô hình ${rec.animation.family}`);
    const dst = `assets/${ref}/lod0.glb`;
    mkdirSync(dirname(join(ctx.outDir, 'animals', dst)), { recursive: true });
    copyFileSync(join(assetsDir, rec.files.lod0), join(ctx.outDir, 'animals', dst));
    return {
      id: a.id,
      species: a.species,
      family: a.family,
      model: dst,
      clips: rec.animation.clips,
      baseSpeed: rec.animation.baseSpeed,
      parts: rec.animation.parts ?? [],
      speed: a.speed ?? rec.animation.baseSpeed,
      scale: a.scale ?? 1,
      colors: a.colors ?? {},
      behavior: a.behavior ?? 'graph:wander',
      spawn: { count: a.spawn?.count ?? 0, around: a.spawn?.around ?? [0, 0], radiusM: a.spawn?.radiusM ?? 15 },
      fleeRadius: a.fleeRadius ?? 0,
      // T-0058: tính cách, đàn, độ sâu tối thiểu (cá).
      temperament: a.temperament ?? (a.fleeRadius ? 'nhut_nhat' : 'tho_o'),
      herd: a.herd ?? false,
      minDepth: a.minDepth ?? 0.4,
      // T-0059: tiếng theo hành vi (id clip của bước audio).
      sounds: a.sounds ?? {},
      // T-0064: tính cách san_dem (sinh vật đêm).
      ...(a.nightChase ? { nightChase: a.nightChase } : {}),
    };
  });
  mkdirSync(join(ctx.outDir, 'animals'), { recursive: true });
  // T-0057: NPC của zone cùng tệp (cùng cách nạp mô hình sinh-vat).
  const npcs = packNpcs(ctx.gameDir, ctx.inputs.files, poly, ctx.outDir);
  writeFileSync(
    join(ctx.outDir, 'animals/animals.json'),
    `${JSON.stringify({ schema: 'animals-zone/1', zone: ctx.zone, animals: out, npcs }, null, 2)}\n`,
  );
  const n = out.reduce((s, a) => s + a.spawn.count, 0);
  return {
    metrics: { species: out.length, individuals: n, npcs: npcs.length },
    warnings,
    summary: `animals ${ctx.zone ?? ''}: ${out.length} loài, ${n} cá thể`,
  };
}
