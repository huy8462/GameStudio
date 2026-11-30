// T-0046 (FR-CHR-30, 41; FR-AST-06; MOD-AST-08 cầu nối Blender; PSC-AST-05 runner blender). Họ `sinh-vat`: người và động
// vật theo 6 họ khung xương (nguoi, thu4_nho, thu4_lon, gia_cam, chim, ca) sinh bằng Blender (creature_gen.py): khung xương
// chuẩn + clip thủ tục → model.glb (skin + animation) — đã ở khung xương của họ nên không cần retarget. Bản ghi asset kind
// 'character' (nguoi) hoặc 'animal', `animation {family, clips, baseSpeed}`; trần tam giác nhân vật 12k / động vật 8k.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { budgetCheck, DEFAULT_CAPS, nextVersion, writeJson, type AssetRecord } from '@gamestudio/asset-import';

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '../../blender/creature/creature_gen.py');

export const CREATURE_FAMILIES = ['nguoi', 'thu4_nho', 'thu4_lon', 'gia_cam', 'chim', 'ca'] as const;

export const CREATURE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['family', 'heightM'],
  properties: {
    family: { enum: [...CREATURE_FAMILIES] },
    heightM: { type: 'number', minimum: 0.05, maximum: 4 },
    lengthM: { type: 'number', minimum: 0.3, maximum: 3 },
    speedScale: { type: 'number', minimum: 0.2, maximum: 3 },
    proportions: {
      type: 'object',
      additionalProperties: false,
      properties: Object.fromEntries(
        ['legs', 'neck', 'head', 'tail'].map((k) => [k, { type: 'number', minimum: 0.2, maximum: 3 }]),
      ),
    },
    colors: {
      type: 'object',
      additionalProperties: false,
      properties: Object.fromEntries(
        ['than', 'da', 'quan', 'chan', 'dau', 'duoi', 'canh'].map((k) => [
          k,
          { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
        ]),
      ),
    },
  },
} as const;

export interface CreatureMeta {
  family: string;
  heightM: number;
  bones: string[];
  clips: Record<string, { durationS: number; loop: boolean }>;
  baseSpeed: { walk: number; run: number };
  tris: number;
  parts: { name: string; color: string }[];
}

/** Chạy Blender sinh một sinh vật; trả bản ghi asset (chưa ghi registry). */
export function forgeCreature(
  r: { id: string; seed: number; params: Record<string, unknown>; tags?: string[]; highRisk?: boolean },
  recipeHash: string,
  o: { assetsDir: string; caps?: Readonly<Record<string, number>>; by: string; nowIso: string; engineCommit?: string },
  reg: readonly AssetRecord[],
): AssetRecord {
  const tmp = mkdtempSync(join(tmpdir(), 'gs-creature-'));
  try {
    const recipeFile = join(tmp, 'r.json');
    writeFileSync(recipeFile, JSON.stringify(r));
    const blender = process.env['GS_BLENDER'] ?? 'blender';
    const p = spawnSync(
      blender,
      [
        '-b',
        '--factory-startup',
        '--python-exit-code',
        '1',
        '--python',
        SCRIPT,
        '--',
        '--recipe',
        recipeFile,
        '--out',
        join(tmp, 'out'),
        '--seed',
        String(r.seed),
      ],
      { encoding: 'utf8', timeout: 300_000, maxBuffer: 64 * 1024 * 1024 },
    );
    if (p.error) throw Object.assign(new Error(`không chạy được Blender (${p.error.message})`), { code: 'ERR-TOOL' });
    const line = (p.stdout ?? '').split(/\r?\n/).find((l) => l.startsWith('GSCREATURE '));
    const res = line ? (JSON.parse(line.slice(11)) as { ok: boolean; error?: string } & CreatureMeta) : undefined;
    if (!res?.ok) throw Object.assign(new Error(res?.error ?? (p.stderr ?? '').slice(-300)), { code: 'ERR-CLI-01' });
    const kind = res.family === 'nguoi' ? 'character' : 'animal';
    const capKind = kind === 'character' ? 'nhan-vat' : 'dong-vat';
    const cap = (o.caps ?? DEFAULT_CAPS)[capKind] ?? 8000;
    const version = nextVersion(reg, r.id);
    const rel = `models/${r.id}/v${version}`;
    mkdirSync(join(o.assetsDir, rel), { recursive: true });
    copyFileSync(join(tmp, 'out/model.glb'), join(o.assetsDir, rel, 'lod0.glb'));
    const bytes = readFileSync(join(o.assetsDir, rel, 'lod0.glb')).length;
    const provRel = `provenance/${r.id}@${version}.json`;
    writeJson(join(o.assetsDir, provRel), {
      schema: 'provenance/1',
      assetId: r.id,
      version,
      createdAt: o.nowIso,
      type: 'generator',
      family: 'sinh-vat',
      generatorVersion: '1.0.0',
      recipeHash,
      seed: r.seed,
      ...(o.engineCommit ? { engineCommit: o.engineCommit } : {}),
    });
    const glb = readFileSync(join(o.assetsDir, rel, 'lod0.glb'));
    const gltf = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8')) as { materials?: unknown[] };
    const stats = {
      lod0Tris: res.tris,
      materials: gltf.materials?.length ?? 0,
      maxTexture: 0,
      sizeMB: Math.round((bytes / 1048576) * 1000) / 1000,
    };
    return {
      schema: 'asset/1',
      id: r.id,
      version,
      kind,
      name: r.id,
      tags: r.tags ?? [res.family],
      source: 'generator',
      license: 'own',
      family: 'sinh-vat',
      recipeRef: `recipes/${r.id}.json`,
      status: 'Nhap',
      highRisk: r.highRisk ?? false,
      files: { lod0: `${rel}/lod0.glb` },
      stats,
      budgetCheck: budgetCheck(stats, cap),
      animation: { family: res.family, bones: res.bones, clips: res.clips, baseSpeed: res.baseSpeed, parts: res.parts },
      provenanceRef: provRel,
      createdBy: o.by,
      createdAt: o.nowIso,
    } as AssetRecord;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
