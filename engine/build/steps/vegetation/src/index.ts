// Bước vegetation (T-0035; EP-WLD-07, MOD-WLD-10, PSC-WLD-10, DTO-WLD-04, 09; FR-WLD-22). Bước node: export run(ctx).
// Theo zone, mỗi lớp world.vegetation: Poisson (khoảng cách minSpacing) trong hộp zone, giữ điểm trong vùng lớp
// (mask forest/farm của heightfield hoặc đa giác), dốc ≤ maxSlope, không ở nước (depth.r8 của bước water), mật độ
// densityPerHa → vegetation/instances-<lớp>.bin (GSIN) + vegetation.json (loài = id cây của bước trees, chunk 64 m).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { deriveSeed, Pcg32 } from '@gamestudio/rng';
import { chunksForZone, readHf, sampleH } from '@gamestudio/step-terrain-mesh';
import { decodeGrayPng, pointInPolygon } from '@gamestudio/step-water';

import { bridson, encodeInstances, placeLayer } from './scatter.js';

export { bridson, encodeInstances, placeLayer } from './scatter.js';
export type { Instance, LayerRule, Rect } from './scatter.js';

export interface VegetationCtx {
  zone: string | null;
  seed: number;
  inputs: { data: Record<string, unknown>; params: Record<string, unknown> };
  upstream: Record<string, { outDir: string }>;
  outDir: string;
  progress?: (pct: number, msg: string) => void;
}

interface VegLayer {
  id: string;
  mask: 'forest' | 'farm' | [number, number][][];
  species: { ref: string; weight: number }[];
  densityPerHa: number;
  minSpacing: number;
  maxSlope: number;
  scale?: [number, number];
  seed: number;
  impostorDistance?: number;
  grass?: { densityPerM2?: number; heightM?: number; colorJitter?: number };
}

export class StepDataError extends Error {
  readonly exitCode = 4;
}

const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
/** 'asset:tree-cao@1' → 'tree-cao'. */
export const treeIdOf = (ref: string): string => ref.replace(/^asset:/, '').replace(/@.*$/, '');

function zonePolygon(ctx: VegetationCtx): [number, number][] {
  type Z = { id?: unknown; polygon?: unknown };
  const z = Object.entries(ctx.inputs.data)
    .filter(([k]) => k.startsWith('/world.json/zones'))
    .flatMap(([, v]) => (Array.isArray(v) ? (v as Z[]) : [v as Z]))
    .find((x) => typeof x === 'object' && x !== null && x.id === ctx.zone);
  if (!z || !Array.isArray(z.polygon)) throw new StepDataError(`vegetation: không có zone '${ctx.zone ?? ''}'`);
  return z.polygon as [number, number][];
}

export function run(ctx: VegetationCtx): { metrics: Record<string, number>; warnings: string[]; summary: string } {
  const erode = ctx.upstream['terrain.erode'];
  const trees = ctx.upstream['trees'];
  if (!erode || !trees) throw new StepDataError('vegetation: thiếu upstream terrain.erode hoặc trees');
  const hfDir = join(erode.outDir, 'hf');
  const hf = readHf(hfDir);
  const poly = zonePolygon(ctx);
  const chunkM = num(ctx.inputs.params['chunkM'], 64);
  const chunks = chunksForZone(hf.meta, poly, chunkM);
  const rect = {
    x0: Math.min(...chunks.map((c) => c.x0)),
    z0: Math.min(...chunks.map((c) => c.z0)),
    x1: Math.max(...chunks.map((c) => c.x0 + c.size)),
    z1: Math.max(...chunks.map((c) => c.z0 + c.size)),
  };
  const known = new Set(
    (
      (JSON.parse(readFileSync(join(trees.outDir, 'trees.json'), 'utf8')) as { trees: { id: string }[] }).trees ?? []
    ).map((t) => t.id),
  );

  const masks = new Map<string, ReturnType<typeof decodeGrayPng>>();
  const inMask = (name: string, x: number, z: number): boolean => {
    let m = masks.get(name);
    if (!m) {
      m = decodeGrayPng(readFileSync(join(hfDir, `mask-${name}.png`)));
      masks.set(name, m);
    }
    const c = Math.round((x - hf.meta.originLocal[0]) / hf.meta.cellM);
    const r = Math.round((z - hf.meta.originLocal[1]) / hf.meta.cellM);
    return c >= 0 && r >= 0 && c < m.w && r < m.h && (m.px[r * m.w + c] ?? 0) >= 128;
  };
  const water = ctx.upstream['water'];
  const depthFile = water ? join(water.outDir, 'water/depth.r8') : '';
  const waterDoc =
    water && existsSync(join(water.outDir, 'water/water.json'))
      ? (JSON.parse(readFileSync(join(water.outDir, 'water/water.json'), 'utf8')) as {
          grid: { width: number; height: number; cellM: number; originLocal: [number, number] };
        })
      : undefined;
  const depth = waterDoc && existsSync(depthFile) ? readFileSync(depthFile) : undefined;
  const inWater = (x: number, z: number): boolean => {
    if (!waterDoc || !depth) return false;
    const g = waterDoc.grid;
    const c = Math.round((x - g.originLocal[0]) / g.cellM);
    const r = Math.round((z - g.originLocal[1]) / g.cellM);
    return c >= 0 && r >= 0 && c < g.width && r < g.height && (depth[r * g.width + c] ?? 0) > 0;
  };
  const slopeDeg = (x: number, z: number): number => {
    const d = hf.meta.cellM;
    const gx = (sampleH(hf, x + d, z) - sampleH(hf, x - d, z)) / (2 * d);
    const gz = (sampleH(hf, x, z + d) - sampleH(hf, x, z - d)) / (2 * d);
    return (Math.atan(Math.sqrt(gx * gx + gz * gz)) * 180) / Math.PI;
  };

  const layers = ((ctx.inputs.data['/world.json/vegetation'] ?? []) as VegLayer[])
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const dir = join(ctx.outDir, 'vegetation');
  mkdirSync(dir, { recursive: true });
  const warnings: string[] = [];
  const outLayers: Record<string, unknown>[] = [];
  let total = 0;
  layers.forEach((layer, li) => {
    ctx.progress?.(Math.round((li / Math.max(1, layers.length)) * 95), `lớp ${layer.id}`);
    const species = layer.species.map((s) => treeIdOf(s.ref));
    for (const s of species) if (!known.has(s)) warnings.push(`lớp ${layer.id}: loài ${s} không có trong bước trees`);
    const rng = new Pcg32(deriveSeed(ctx.seed, 'vegetation', layer.id, layer.seed));
    const pts = bridson(rect, Math.max(layer.minSpacing, 0.5), 30, rng);
    const area = (x: number, z: number): boolean =>
      pointInPolygon(x, z, poly) &&
      (Array.isArray(layer.mask) ? layer.mask.some((p) => pointInPolygon(x, z, p)) : inMask(layer.mask, x, z));
    const list = placeLayer(
      pts,
      {
        densityPerHa: layer.densityPerHa,
        minSpacing: layer.minSpacing,
        maxSlope: layer.maxSlope,
        scale: layer.scale ?? [0.8, 1.2],
        weights: layer.species.map((s) => s.weight),
        areaM2: (rect.x1 - rect.x0) * (rect.z1 - rect.z0),
      },
      rng,
      { inArea: area, slopeDeg, inWater, height: (x, z) => sampleH(hf, x, z) },
    );
    const enc = encodeInstances(list, chunkM);
    writeFileSync(join(dir, `instances-${layer.id}.bin`), enc.bin);
    total += list.length;
    outLayers.push({
      id: layer.id,
      file: `instances-${layer.id}.bin`,
      count: list.length,
      species,
      impostorDistance: layer.impostorDistance ?? num(ctx.inputs.params['impostorDistance'], 30),
      ...(layer.grass ? { grass: layer.grass } : {}), // T-0036: cỏ sinh lúc chạy (PSC-WLD-10), chỉ chuyển tham số
      chunks: enc.chunks,
    });
  });
  writeFileSync(
    join(dir, 'vegetation.json'),
    `${JSON.stringify({ schema: 'vegetation-zone/1', zone: ctx.zone, chunkM, layers: outLayers }, null, 2)}\n`,
  );
  ctx.progress?.(100, 'xong');
  return {
    metrics: { layers: outLayers.length, instances: total },
    warnings,
    summary: `vegetation ${ctx.zone ?? ''}: ${total} cây, ${outLayers.length} lớp`,
  };
}
