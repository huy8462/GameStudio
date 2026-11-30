// T-0041 (MOD-AST-06 pipeline; PSC-AST-01…04; FR-AST-02…05; AC-03-01, 02; EP-AST-01). `engine asset import`: tệp glb/
// gltf đã tải + tệp nguồn → kiểm license (từ chối trước khi xử lý) → chuẩn hoá → LOD 100/40/15 % → đồng bộ màu palette
// → ghi glb (Meshopt), bằng chứng, provenance cc0, bản ghi `Nhap` trong registry của game. Lỗi: ERR-AST-01/02/04 (thoát 4).
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';

import type { Document } from '@gltf-transform/core';
import { meshopt } from '@gltf-transform/functions';
import { sha256Hex } from '@gamestudio/schema';
import { MeshoptEncoder } from 'meshoptimizer';

import { countTris, getIO, makeLods, normalize } from './geometry.js';
import { checkLicense, loadLicenseConfig, normalizeLicense, type SourceMeta } from './license.js';
import { syncMaterials, type PaletteColor, type SyncReport } from './material-sync.js';
import {
  budgetCheck,
  DEFAULT_CAPS,
  nextVersion,
  readRegistry,
  slug,
  writeJson,
  writeRegistry,
  type AssetRecord,
} from './registry.js';

export interface ImportOptions {
  file: string;
  /** Tệp nguồn JSON (SourceMeta); mặc định `<file>.source.json`. */
  sourceFile?: string;
  /** Tệp bằng chứng license (ảnh chụp trang, JSON API); mặc định chính tệp nguồn. */
  evidenceFile?: string;
  assetsDir: string;
  configDir: string;
  /** Loại trần tam giác (CFG-AST-02): prop-nho, prop-vua, nha, cay, nhan-vat, dong-vat. */
  capKind: string;
  caps?: Readonly<Record<string, number>>;
  /** `<loai>-<ten>-<bien-the>`: loai = 'mo-hinh' mặc định, ten từ title, bien-the 'a'. */
  name?: string;
  variant?: string;
  realSize?: [number, number, number];
  palette?: PaletteColor[];
  highRisk?: boolean;
  by: string;
  nowIso: string;
}

export type ImportResult =
  { ok: true; record: AssetRecord; sync: SyncReport } | { ok: false; code: string; message: string };

/** Ghi glb nén Meshopt (cùng cách terrain.mesh). Dùng chung cho asset-forge. */
export async function writeGlb(doc: Document, path: string): Promise<number> {
  await MeshoptEncoder.ready;
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const bytes = await (await getIO()).writeBinary(doc);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
  return bytes.length;
}
function maxTexture(doc: Document): number {
  let m = 0;
  for (const t of doc.getRoot().listTextures()) {
    const s = t.getSize();
    if (s) m = Math.max(m, s[0], s[1]);
  }
  return m;
}

export async function importAsset(o: ImportOptions): Promise<ImportResult> {
  const ext = extname(o.file).toLowerCase();
  if (ext !== '.glb' && ext !== '.gltf')
    return {
      ok: false,
      code: 'ERR-AST-03',
      message: `chỉ nhận .glb/.gltf (FBX/OBJ: đổi bằng Blender trước), nhận ${ext}`,
    };
  const sourceFile = o.sourceFile ?? `${o.file}.source.json`;
  const meta = JSON.parse(readFileSync(sourceFile, 'utf8')) as SourceMeta;
  const lic = checkLicense(meta, 'model', loadLicenseConfig(o.configDir));
  if (!lic.ok) return { ok: false, code: lic.code, message: lic.message };

  const reg = readRegistry(o.assetsDir);
  const id = o.name ?? `mo-hinh-${slug(meta.title) || 'khong-ten'}-${o.variant ?? 'a'}`;
  if (!/^[a-z0-9]+(-[a-z0-9]+)+$/.test(id))
    return { ok: false, code: 'ERR-AST-03', message: `tên asset sai quy ước: ${id}` };
  const version = nextVersion(reg, id);
  const cap = (o.caps ?? DEFAULT_CAPS)[o.capKind];
  if (cap === undefined)
    return { ok: false, code: 'ERR-AST-03', message: `không có trần tam giác cho loại ${o.capKind}` };

  const doc = await (await getIO()).read(o.file);
  const size = await normalize(doc, { id, ...(o.realSize ? { realSize: o.realSize } : {}) });
  const sync = await syncMaterials(doc, o.palette ?? []);
  let lods;
  try {
    lods = await makeLods(doc, cap);
  } catch (e) {
    return { ok: false, code: (e as { code?: string }).code ?? 'ERR-AST-04', message: (e as Error).message };
  }

  const rel = `models/${id}/v${version}`;
  let bytes = 0;
  for (const [i, d] of lods.docs.entries()) bytes += await writeGlb(d, join(o.assetsDir, rel, `lod${i}.glb`));

  const evFile = o.evidenceFile ?? sourceFile;
  const evBytes = readFileSync(evFile);
  const evSha = sha256Hex(evBytes);
  const evRel = `evidence/${evSha}${extname(evFile) || '.bin'}`;
  mkdirSync(join(o.assetsDir, 'evidence'), { recursive: true });
  copyFileSync(evFile, join(o.assetsDir, evRel));
  const provRel = `provenance/${id}@${version}.json`;
  writeJson(join(o.assetsDir, provRel), {
    schema: 'provenance/1',
    assetId: id,
    version,
    createdAt: o.nowIso,
    type: 'cc0',
    url: meta.url,
    author: meta.author,
    title: meta.title,
    license: normalizeLicense(meta.license),
    retrievedAt: meta.retrievedAt,
    sourceName: lic.source.name,
    evidence: { file: evRel, sha256: evSha },
  });

  const stats = {
    lod0Tris: lods.tris[0] ?? countTris(doc),
    lod1Tris: lods.tris[1] ?? 0,
    lod2Tris: lods.tris[2] ?? 0,
    materials: doc.getRoot().listMaterials().length,
    maxTexture: maxTexture(doc),
    sizeMB: Math.round((bytes / 1048576) * 1000) / 1000,
  };
  const record: AssetRecord = {
    schema: 'asset/1',
    id,
    version,
    kind: 'model',
    name: meta.title,
    tags: [o.capKind],
    source: 'cc0',
    license: lic.license,
    status: 'Nhap',
    highRisk: o.highRisk ?? false,
    realSize: size,
    files: { lod0: `${rel}/lod0.glb`, lod1: `${rel}/lod1.glb`, lod2: `${rel}/lod2.glb` },
    stats,
    budgetCheck: budgetCheck(stats, cap),
    provenanceRef: provRel,
    createdBy: o.by,
    createdAt: o.nowIso,
  };
  writeRegistry(o.assetsDir, [...reg, record]);
  return { ok: true, record, sync };
}
