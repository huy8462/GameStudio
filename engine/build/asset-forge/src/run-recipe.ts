// T-0042 (MOD-AST-07 run-recipe; PSC-AST-05; FR-AST-08, 10; DTO-AST-02, 03; EP-AST-02; AC-03-03). Chạy recipe:
// kiểm phiên bản generator + tham số (Ajv) → rng = Pcg32(deriveSeed(seed, family, version)) → dựng lưới → collider →
// LOD (trần theo loại, 100/40/15 %) → glb Meshopt + collider.json → provenance generator {recipeHash} → bản ghi `Nhap`.
// Biến thể: seed_i = deriveSeed(seed, 'variant', i), tham số trong `safeRanges` lấy đều theo Pcg32(seed_i).
import { join } from 'node:path';

import {
  budgetCheck,
  DEFAULT_CAPS,
  makeLods,
  nextVersion,
  readRegistry,
  writeGlb,
  writeJson,
  writeRegistry,
  type AssetRecord,
} from '@gamestudio/asset-import';
import { deriveSeed, Pcg32 } from '@gamestudio/rng';
import { canonicalize, createAjv, sha256Hex } from '@gamestudio/schema';

import { CREATURE_SCHEMA, forgeCreature } from './creature.js';
import { autoCollider, toDocument } from './gltf.js';
import { bounds, triCount } from './mesh.js';
import { getGenerator } from './registry.js';

export interface Recipe {
  schemaVersion?: number;
  id: string;
  family: string;
  generatorVersion: string;
  seed: number;
  params: Record<string, unknown>;
  variants?: { count: number; safeRanges: Record<string, [number, number]> };
  materialRefs?: Record<string, string>;
  realSize?: [number, number, number];
  tags?: string[];
  highRisk?: boolean;
}

export interface ForgeOptions {
  assetsDir: string;
  caps?: Readonly<Record<string, number>>;
  by: string;
  nowIso: string;
  engineCommit?: string;
}

export type ForgeResult = { ok: true; assets: AssetRecord[] } | { ok: false; code: string; message: string };

/** '^1' / '1.x' / '1.2.0': khớp phần major (và minor nếu ghi). */
export function semverOk(have: string, want: string): boolean {
  const [hM, hm] = have.split('.').map(Number);
  const w = want.replace(/^[\^~]/, '').split('.');
  if (Number(w[0]) !== hM) return false;
  return want.startsWith('^') || w[1] === undefined || w[1] === 'x' || Number(w[1]) === hm;
}

export function variantParams(r: Recipe, i: number): { seed: number; params: Record<string, unknown> } {
  const seed = deriveSeed(r.seed, 'variant', i);
  const rng = new Pcg32(seed);
  const params = { ...r.params };
  for (const k of Object.keys(r.variants?.safeRanges ?? {}).sort()) {
    const [a, b] = r.variants?.safeRanges[k] as [number, number];
    const v = a + (b - a) * rng.float();
    params[k] = Number.isInteger(a) && Number.isInteger(b) ? Math.round(v) : Math.round(v * 1000) / 1000;
  }
  return { seed, params };
}

async function forgeOne(
  r: Recipe,
  id: string,
  seed: number,
  params: Record<string, unknown>,
  recipeHash: string,
  o: ForgeOptions,
  reg: AssetRecord[],
): Promise<AssetRecord> {
  const g = getGenerator(r.family);
  if (!g) throw Object.assign(new Error(`không có generator họ ${r.family}`), { code: 'ERR-CLI-01' });
  const ajv = createAjv();
  const schema = g.schemaFor?.(params) ?? g.paramsSchema;
  if (!ajv.validate(schema, params))
    throw Object.assign(new Error(`tham số sai: ${ajv.errorsText(ajv.errors)}`), { code: 'ERR-CLI-01' });
  const mb = g.build(params, new Pcg32(deriveSeed(seed, g.family, g.version)));
  if (triCount(mb) === 0) throw Object.assign(new Error('generator không sinh tam giác nào'), { code: 'ERR-CLI-01' });
  const cap = (o.caps ?? DEFAULT_CAPS)[g.capKind] ?? 8000;
  const lods = await makeLods(toDocument(mb, id, r.materialRefs), cap, g.lodKeep === true);
  const version = nextVersion(reg, id);
  const rel = `models/${id}/v${version}`;
  let bytes = 0;
  for (const [i, d] of lods.docs.entries()) bytes += await writeGlb(d, join(o.assetsDir, rel, `lod${i}.glb`));
  const col = autoCollider(mb);
  writeJson(join(o.assetsDir, rel, 'collider.json'), col);
  const { min, max } = bounds(mb);
  const realSize = min.map((m, i) => Math.round(((max[i] ?? m) - m) * 1000) / 1000) as [number, number, number];
  const provRel = `provenance/${id}@${version}.json`;
  writeJson(join(o.assetsDir, provRel), {
    schema: 'provenance/1',
    assetId: id,
    version,
    createdAt: o.nowIso,
    type: 'generator',
    family: g.family,
    generatorVersion: g.version,
    recipeHash,
    seed,
    ...(o.engineCommit ? { engineCommit: o.engineCommit } : {}),
  });
  const stats = {
    lod0Tris: lods.tris[0] ?? 0,
    lod1Tris: lods.tris[1] ?? 0,
    lod2Tris: lods.tris[2] ?? 0,
    materials: 1, // T-0048: một vật liệu bảng màu
    maxTexture: 0,
    sizeMB: Math.round((bytes / 1048576) * 1000) / 1000,
  };
  return {
    schema: 'asset/1',
    id,
    version,
    kind: 'model',
    name: id,
    tags: r.tags ?? [],
    source: 'generator',
    license: 'own',
    family: g.family,
    recipeRef: `recipes/${r.id}.json`,
    status: 'Nhap',
    highRisk: r.highRisk ?? false,
    realSize,
    files: {
      lod0: `${rel}/lod0.glb`,
      lod1: `${rel}/lod1.glb`,
      lod2: `${rel}/lod2.glb`,
      collider: `${rel}/collider.json`,
    },
    stats,
    budgetCheck: budgetCheck(stats, cap),
    provenanceRef: provRel,
    createdBy: o.by,
    createdAt: o.nowIso,
  };
}

/** Chạy recipe; `variants` (CLI --variants n hoặc recipe.variants.count) sinh n biến thể `<id>-<i>` thay vì bản gốc. */
export async function runRecipe(r: Recipe, o: ForgeOptions, variants?: number): Promise<ForgeResult> {
  if (r.family === 'sinh-vat') return runCreature(r, o);
  const g = getGenerator(r.family);
  if (!g) return { ok: false, code: 'ERR-CLI-01', message: `không có generator họ ${r.family}` };
  if (!semverOk(g.version, r.generatorVersion))
    return {
      ok: false,
      code: 'ERR-CLI-01',
      message: `generator ${g.family} ${g.version} không khớp ${r.generatorVersion}`,
    };
  const recipeHash = `sha256:${sha256Hex(canonicalize(r))}`;
  const reg = readRegistry(o.assetsDir);
  const n = variants ?? 0;
  const out: AssetRecord[] = [];
  try {
    if (n <= 0) out.push(await forgeOne(r, r.id, r.seed, r.params, recipeHash, o, reg));
    else
      for (let i = 0; i < n; i++) {
        const v = variantParams(r, i);
        out.push(await forgeOne(r, `${r.id}-${i + 1}`, v.seed, v.params, recipeHash, o, reg));
      }
  } catch (e) {
    return { ok: false, code: (e as { code?: string }).code ?? 'ERR-CLI-01', message: (e as Error).message };
  }
  writeRegistry(o.assetsDir, [...reg, ...out]);
  return { ok: true, assets: out };
}

/** T-0046: họ `sinh-vat` chạy Blender (không biến thể tự động: mỗi loài một recipe, FR-CHR-25). */
function runCreature(r: Recipe, o: ForgeOptions): ForgeResult {
  const ajv = createAjv();
  if (!semverOk('1.0.0', r.generatorVersion))
    return { ok: false, code: 'ERR-CLI-01', message: `generator sinh-vat 1.0.0 không khớp ${r.generatorVersion}` };
  if (!ajv.validate(CREATURE_SCHEMA, r.params))
    return { ok: false, code: 'ERR-CLI-01', message: `tham số sai: ${ajv.errorsText(ajv.errors)}` };
  const reg = readRegistry(o.assetsDir);
  try {
    const rec = forgeCreature(r, `sha256:${sha256Hex(canonicalize(r))}`, o, reg);
    writeRegistry(o.assetsDir, [...reg, rec]);
    return { ok: true, assets: [rec] };
  } catch (e) {
    return { ok: false, code: (e as { code?: string }).code ?? 'ERR-CLI-01', message: (e as Error).message };
  }
}
