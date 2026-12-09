// T-0045 (EP-WLD-08, MOD-WLD-11, PSC-WLD-12; FR-WLD-25…27; FR-AST-29, AC-03-04). Bước placement theo zone: lưới chiếm chỗ
// 0,5 m đánh dấu đối tượng đặt tay (placedObjects, bán kính chiếm chỗ theo asset) và vùng regions kind=no_place; mỗi luật
// (sắp theo id) rải Poisson Bridson trong vùng (đa giác hoặc region id) ∩ zone với seed deriveSeed(seed,'placement',zone,
// rule.seed), bỏ điểm dốc quá, trên nước (trừ onWater), gần nước (avoidWaterM), bị chiếm; số lượng theo count [a,b] hoặc
// densityPerHa. Mọi asset được dùng phải qua kiểm provenance (asset check) — thiếu thì bước lỗi và chỉ rõ asset.
// Đầu ra placement/placement.json {objects:[{asset, x,y,z, yaw, scale, source, rule?, id?, visibleIf?} (T-0064: id + visibleIf của đối tượng đặt tay)], assets:{id@v: {lod0, lod1?, collider?}}},
// và chép glb của asset vào placement/assets/<id>@<v>/.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { checkAssets, readRegistry, resolveRef } from '@gamestudio/asset-import';
import { deriveSeed, Pcg32 } from '@gamestudio/rng';
import { chunksForZone, readHf, sampleH } from '@gamestudio/step-terrain-mesh';
import { bridson } from '@gamestudio/step-vegetation';
import { pointInPolygon } from '@gamestudio/step-water';

import { Occupancy } from './occupancy.js';

export interface PlacementCtx {
  zone: string | null;
  seed: number;
  gameDir: string;
  inputs: { data: Record<string, unknown>; files: string[]; params: Record<string, unknown> };
  upstream: Record<string, { outDir: string }>;
  outDir: string;
  progress?: (pct: number, msg: string) => void;
}

export class StepDataError extends Error {
  readonly exitCode = 4;
}

type Poly = [number, number][];
interface Rule {
  id: string;
  ref: string;
  region: Poly | string;
  count?: [number, number];
  densityPerHa?: number;
  minSpacing: number;
  maxSlope: number;
  alignToNormal?: boolean;
  onWater?: boolean;
  avoidRoadM?: number;
  avoidWaterM?: number;
  scale?: [number, number];
  seed: number;
}
interface Placed {
  id: string;
  assetId: string;
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: number | [number, number, number];
  snap?: boolean;
  visibleIf?: string;
}
export interface PlacedOut {
  asset: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  source: 'rule' | 'manual';
  rule?: string;
  /** T-0064: id đối tượng đặt tay và điều kiện hiện (biểu thức trạng thái game, runtime đánh giá). */
  id?: string;
  visibleIf?: string;
}

const ref = (r: string): string => r.replace(/^asset:/, '');
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

function zonePolygon(ctx: PlacementCtx): Poly {
  type Z = { id?: unknown; polygon?: unknown };
  const z = Object.entries(ctx.inputs.data)
    .filter(([k]) => k.startsWith('/world.json/zones'))
    .flatMap(([, v]) => (Array.isArray(v) ? (v as Z[]) : [v as Z]))
    .find((x) => typeof x === 'object' && x !== null && x.id === ctx.zone);
  if (!z || !Array.isArray(z.polygon)) throw new StepDataError(`placement: không có zone '${ctx.zone ?? ''}'`);
  return z.polygon as Poly;
}

export function run(ctx: PlacementCtx): { metrics: Record<string, number>; warnings: string[]; summary: string } {
  const erode = ctx.upstream['terrain.erode'];
  if (!erode) throw new StepDataError('placement: thiếu upstream terrain.erode');
  const hf = readHf(join(erode.outDir, 'hf'));
  const poly = zonePolygon(ctx);
  const rules = ((ctx.inputs.data['/world.json/placementRules'] ?? []) as Rule[])
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const manual = ((ctx.inputs.data['/world.json/placedObjects'] ?? []) as Placed[]).filter((p) =>
    pointInPolygon(p.position[0], p.position[2], poly),
  );
  const regions = (ctx.inputs.data['/world.json/regions'] ?? []) as { id: string; kind?: string; polygon: Poly }[];
  const assetsDir = join(ctx.gameDir, 'assets');
  const refs = [...new Set([...rules.map((r) => ref(r.ref)), ...manual.map((p) => ref(p.assetId))])].sort();

  // FR-AST-29, AC-03-04: asset dùng trong game phải có provenance hợp lệ, không thì build Fail chỉ rõ asset.
  const check = checkAssets(assetsDir, { refs });
  const bad = check.checks.filter((c) => c.result === 'fail');
  if (bad.length > 0)
    throw new StepDataError(
      `placement: asset thiếu provenance hợp lệ: ${bad.map((c) => `${c.id} (${c.message})`).join('; ')}`,
    );
  const reg = readRegistry(assetsDir);
  const footprint = new Map<string, number>();
  const assets: Record<string, { lod0: string; lod1?: string; collider?: string }> = {};
  for (const r of refs) {
    const a = resolveRef(reg, r);
    if (!a) continue;
    const size = a.realSize ?? [1, 1, 1];
    footprint.set(r, Math.max(0.25, Math.hypot(size[0], size[2]) / 2));
    const files: { lod0: string; lod1?: string; collider?: string } = { lod0: '' };
    for (const k of ['lod0', 'lod1', 'collider'] as const) {
      const src = a.files[k];
      if (!src || !existsSync(join(assetsDir, src))) continue;
      const dst = `assets/${r}/${src.split('/').pop() ?? k}`;
      mkdirSync(dirname(join(ctx.outDir, 'placement', dst)), { recursive: true });
      copyFileSync(join(assetsDir, src), join(ctx.outDir, 'placement', dst));
      files[k] = dst;
    }
    assets[r] = files;
  }

  const occ = new Occupancy(0.5);
  for (const rg of regions) if (rg.kind === 'no_place') occ.markPolygon(rg.polygon);
  const out: PlacedOut[] = [];
  for (const p of manual) {
    const a = ref(p.assetId);
    const s = typeof p.scale === 'number' ? p.scale : (p.scale?.[0] ?? 1);
    occ.markCircle(p.position[0], p.position[2], (footprint.get(a) ?? 0.5) * s);
    out.push({
      asset: a,
      x: p.position[0],
      y: r3(p.position[1] + (p.snap ? sampleH(hf, p.position[0], p.position[2]) : 0)),
      z: p.position[2],
      yaw: ((p.rotation?.[0] ?? 0) * Math.PI) / 180,
      scale: s,
      source: 'manual',
      id: p.id,
      ...(p.visibleIf ? { visibleIf: p.visibleIf } : {}),
    });
  }

  const slopeDeg = (x: number, z: number): number => {
    const d = hf.meta.cellM;
    const gx = (sampleH(hf, x + d, z) - sampleH(hf, x - d, z)) / (2 * d);
    const gz = (sampleH(hf, x, z + d) - sampleH(hf, x, z - d)) / (2 * d);
    return (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI;
  };
  const water = ctx.upstream['water'];
  const wdoc =
    water && existsSync(join(water.outDir, 'water/water.json'))
      ? (JSON.parse(readFileSync(join(water.outDir, 'water/water.json'), 'utf8')) as {
          grid: { width: number; height: number; cellM: number; originLocal: [number, number] };
          zones?: unknown;
        })
      : undefined;
  const depth = wdoc && water ? readFileSync(join(water.outDir, 'water/depth.r8')) : undefined;
  const waterAt = (x: number, z: number): number => {
    if (!wdoc || !depth) return 0;
    const g = wdoc.grid;
    const c = Math.round((x - g.originLocal[0]) / g.cellM);
    const r = Math.round((z - g.originLocal[1]) / g.cellM);
    return c >= 0 && r >= 0 && c < g.width && r < g.height ? (depth[r * g.width + c] ?? 0) : 0;
  };
  const nearWater = (x: number, z: number, m: number): boolean => {
    if (m <= 0) return waterAt(x, z) > 0;
    for (const [dx, dz] of [
      [0, 0],
      [m, 0],
      [-m, 0],
      [0, m],
      [0, -m],
    ] as const)
      if (waterAt(x + dx, z + dz) > 0) return true;
    return false;
  };
  const chunks = chunksForZone(hf.meta, poly, 64);
  const rect = {
    x0: Math.min(...chunks.map((c) => c.x0)),
    z0: Math.min(...chunks.map((c) => c.z0)),
    x1: Math.max(...chunks.map((c) => c.x0 + c.size)),
    z1: Math.max(...chunks.map((c) => c.z0 + c.size)),
  };
  const warnings: string[] = [];
  const report: Record<string, unknown>[] = [];
  rules.forEach((rule, ri) => {
    ctx.progress?.(Math.round((ri / Math.max(1, rules.length)) * 95), `luật ${rule.id}`);
    const area = typeof rule.region === 'string' ? regions.find((g) => g.id === rule.region)?.polygon : rule.region;
    if (!area) {
      warnings.push(`luật ${rule.id}: không có region ${String(rule.region)}`);
      return;
    }
    const rng = new Pcg32(deriveSeed(ctx.seed, 'placement', ctx.zone ?? '', rule.seed));
    const inside = (x: number, z: number): boolean => pointInPolygon(x, z, poly) && pointInPolygon(x, z, area);
    const xs = area.map((p) => p[0]);
    const zs = area.map((p) => p[1]);
    const r = {
      x0: Math.max(rect.x0, Math.min(...xs)),
      z0: Math.max(rect.z0, Math.min(...zs)),
      x1: Math.min(rect.x1, Math.max(...xs)),
      z1: Math.min(rect.z1, Math.max(...zs)),
    };
    const areaM2 = Math.max(0, r.x1 - r.x0) * Math.max(0, r.z1 - r.z0);
    const target = rule.count
      ? rng.int(rule.count[0], rule.count[1])
      : Math.round(((rule.densityPerHa ?? 0) * areaM2) / 10000);
    const cands = areaM2 > 0 ? bridson(r, Math.max(0.5, rule.minSpacing), 30, rng) : [];
    const a = ref(rule.ref);
    const fr = footprint.get(a) ?? 0.5;
    const rej = { slope: 0, occupied: 0, outside: 0, water: 0 };
    let placed = 0;
    for (const [x, z] of cands) {
      if (placed >= target) break;
      const yaw = rng.float() * Math.PI * 2;
      const su = rng.float();
      const scale = rule.scale ? rule.scale[0] + (rule.scale[1] - rule.scale[0]) * su : 1;
      if (!inside(x, z)) {
        rej.outside++;
        continue;
      }
      if (rule.onWater ? waterAt(x, z) === 0 : nearWater(x, z, rule.avoidWaterM ?? 0)) {
        rej.water++;
        continue;
      }
      if (!rule.onWater && slopeDeg(x, z) > rule.maxSlope) {
        rej.slope++;
        continue;
      }
      if (occ.blocked(x, z, fr * scale)) {
        rej.occupied++;
        continue;
      }
      occ.markCircle(x, z, fr * scale);
      out.push({
        asset: a,
        x: r3(x),
        y: r3(sampleH(hf, x, z)),
        z: r3(z),
        yaw: r3(yaw),
        scale: r3(scale),
        source: 'rule',
        rule: rule.id,
      });
      placed++;
    }
    if (placed < target) warnings.push(`luật ${rule.id}: đặt ${placed}/${target}`);
    report.push({ rule: rule.id, target, placed, rejected: rej });
  });

  mkdirSync(join(ctx.outDir, 'placement'), { recursive: true });
  writeFileSync(
    join(ctx.outDir, 'placement/placement.json'),
    `${JSON.stringify({ schema: 'placement-zone/1', zone: ctx.zone, assets, objects: out, rules: report }, null, 2)}\n`,
  );
  ctx.progress?.(100, 'xong');
  return {
    metrics: { objects: out.length, manual: manual.length, rules: rules.length, assets: refs.length },
    warnings,
    summary: `placement ${ctx.zone ?? ''}: ${out.length} đối tượng (${manual.length} đặt tay), ${refs.length} asset`,
  };
}
