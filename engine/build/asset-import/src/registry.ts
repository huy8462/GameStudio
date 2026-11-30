// T-0041 (MOD-AST-17 registry/file-registry; DTO-AST-01, 03; CFG-AST-02). Kho asset theo game ở tệp:
// assets/registry.json {schema:'asset-registry/1', assets: AssetRecord[]} (sắp theo id rồi version),
// assets/models/<id>/v<n>/{lod0,lod1,lod2}.glb, assets/provenance/<id>@<n>.json, assets/evidence/<sha256>.<ext>.
// Trần tam giác LOD0 theo loại asset (CFG-AST-02, đề xuất DDD; budgets.json có `assetCaps` thì ghi đè).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { evaluate, worst, type BudgetEvaluation } from '@gamestudio/schema';

export const DEFAULT_CAPS: Readonly<Record<string, number>> = {
  'prop-nho': 3000,
  'prop-vua': 8000,
  nha: 15000,
  cay: 8000,
  'nhan-vat': 12000,
  'dong-vat': 8000,
};

export type AssetStatus = 'Nhap' | 'ChoDuyet' | 'DaDuyet' | 'BiTuChoi' | 'NgungDung';

export interface AssetRecord {
  schema: 'asset/1';
  id: string;
  version: number;
  kind: 'model' | 'character' | 'animal' | 'material' | 'hdri' | 'audio' | 'texture';
  name: string;
  tags: string[];
  source: 'cc0' | 'generator' | 'edited' | 'ai';
  license: string;
  family?: string;
  recipeRef?: string;
  status: AssetStatus;
  highRisk: boolean;
  realSize?: [number, number, number];
  files: { lod0: string; lod1?: string; lod2?: string; collider?: string; thumb?: string; turntable?: string[] };
  stats: {
    lod0Tris: number;
    lod1Tris?: number;
    lod2Tris?: number;
    materials: number;
    maxTexture: number;
    sizeMB: number;
  };
  budgetCheck: BudgetEvaluation;
  reviews?: {
    round: number;
    decision: 'approve' | 'reject';
    by: string;
    at: string;
    reason?: string;
    scope?: 'batch';
  }[];
  /** T-0046: sinh vật có khung xương họ + clip (sinh-vat). */
  animation?: {
    family: string;
    bones: string[];
    clips: Record<string, { durationS: number; loop: boolean }>;
    baseSpeed: { walk: number; run: number };
    /** T-0047: thứ tự điểm ảnh bảng màu (một vật liệu). */
    parts?: { name: string; color: string }[];
  };
  provenanceRef: string;
  createdBy: string;
  createdAt: string;
}

const regPath = (assetsDir: string): string => join(assetsDir, 'registry.json');

export function readRegistry(assetsDir: string): AssetRecord[] {
  const p = regPath(assetsDir);
  if (!existsSync(p)) return [];
  return (JSON.parse(readFileSync(p, 'utf8')) as { assets: AssetRecord[] }).assets;
}

export function writeRegistry(assetsDir: string, assets: AssetRecord[]): void {
  const sorted = [...assets].sort((a, b) => (a.id === b.id ? a.version - b.version : a.id < b.id ? -1 : 1));
  mkdirSync(assetsDir, { recursive: true });
  writeFileSync(regPath(assetsDir), `${JSON.stringify({ schema: 'asset-registry/1', assets: sorted }, null, 2)}\n`);
}

export function nextVersion(assets: readonly AssetRecord[], id: string): number {
  return Math.max(0, ...assets.filter((a) => a.id === id).map((a) => a.version)) + 1;
}

export function writeJson(path: string, v: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(v, null, 2)}\n`);
}

/** Thông số so ngân sách (PSC-AST-06, DDD-00 PSC-GEN-04): tam giác LOD0 và cạnh texture (≤ 2048) theo tỉ lệ pass/warn/fail;
 * số vật liệu là ngưỡng cứng ≤ 4 (FR-AST-05: đủ 4 vẫn đạt, không warn như tỉ lệ). */
export function budgetCheck(stats: AssetRecord['stats'], cap: number): BudgetEvaluation {
  const e = evaluate({ lod0Tris: stats.lod0Tris, maxTexture: stats.maxTexture }, { lod0Tris: cap, maxTexture: 2048 });
  const mat = {
    id: 'materials',
    result: stats.materials <= 4 ? 'pass' : 'fail',
    value: stats.materials,
    limit: 4,
  } as const;
  const checks = [...e.checks, mat].sort((a, b) => (a.id < b.id ? -1 : 1));
  return { result: worst(checks.map((c) => c.result)), checks };
}

/** `<loai>-<ten>-<bien-the>` từ chữ tiếng Việt tự do (bỏ dấu, chữ thường, gạch nối). */
export function slug(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
