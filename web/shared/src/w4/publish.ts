// Xuất bản, link chơi thử, credit (W4; FR-WEB-36…39, 55, 64, 65; FR-AST-30; DDD-08 TBL-WEB-17, 18, PSC-WEB-09, 21).
// Thuần, dùng chung api, worker và SPA. T-0089, T-0090.

export type LinkMode = 'coDinh' | 'moiNhat';
export const LINK_TTL_DAYS = [1, 7, 30, null] as const;
export type LinkTtl = (typeof LINK_TTL_DAYS)[number];

export interface PublicationView {
  id: string;
  publicId: string;
  n: number;
  dataVersion: number;
  notMet: boolean;
  /** Chủ game đã xác nhận bản "chưa đạt" (EP-WEB-29). Bản đạt tự xác nhận. */
  confirmed: boolean;
  qa: { result: string; reasons: string[] };
  url: string;
  createdAt: string;
  takenDownAt: string | null;
  takedownReason: string | null;
  changes: { kind: string; id: string; op: string }[];
  changesMore: number;
  credits: Credits;
}

export interface LinkView {
  id: string;
  publicationId: string;
  publicationN: number;
  mode: LinkMode;
  tokenHint: string;
  expiresAt: string | null;
  requireLogin: boolean;
  createdAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  /** Chỉ có trong trả lời tạo link (token hiện một lần, PSC-WEB-09). */
  url?: string;
}

/** Nhóm credit theo FR-AST-30. */
export const CREDIT_GROUPS = ['ban_do', 'mo_hinh', 'vat_lieu', 'am_thanh', 'dich_vu_ai', 'ma_nguon', 'khac'] as const;
export type CreditGroup = (typeof CREDIT_GROUPS)[number];
export const CREDIT_GROUP_VI: Record<CreditGroup, string> = {
  ban_do: 'Dữ liệu bản đồ',
  mo_hinh: 'Mô hình 3D',
  vat_lieu: 'Vật liệu, HDRI',
  am_thanh: 'Âm thanh',
  dich_vu_ai: 'Dịch vụ AI',
  ma_nguon: 'Mã nguồn',
  khac: 'Khác',
};

export interface CreditItem {
  name: string;
  author?: string;
  license: string;
  url?: string;
  ref?: string;
}
export type Credits = Partial<Record<CreditGroup, CreditItem[]>>;

/** Asset tối thiểu để dựng credit và kiểm provenance (FR-WEB-39). */
export interface CreditAsset {
  ref: string;
  name: string;
  kind: string;
  status: string;
  source: { origin?: unknown; license?: unknown; author?: unknown; url?: unknown };
}

const REF_RE = /^asset:([a-z0-9][a-z0-9._-]{0,79})@([1-9]\d{0,5})$/;

/** Mọi tham chiếu `asset:<id>@<ver>` trong dữ liệu game (FR-AST-37), sắp xếp, không trùng. */
export function collectAssetRefs(data: Readonly<Record<string, unknown>>): string[] {
  const out = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === 'string') {
      if (REF_RE.test(v)) out.add(v);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(data);
  return [...out].sort();
}

export function parseAssetRef(ref: string): { assetId: string; version: number } | null {
  const m = REF_RE.exec(ref);
  return m ? { assetId: m[1] as string, version: Number(m[2]) } : null;
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Asset có provenance hợp lệ: đã duyệt, có nguồn và license (FR-WEB-39; FR-AST-31). */
export function hasProvenance(a: CreditAsset): boolean {
  return a.status === 'DaDuyet' && str(a.source.origin) !== '' && str(a.source.license) !== '';
}

/** Ref thiếu provenance: không có trong kho, chưa duyệt, hoặc thiếu nguồn/license. */
export function missingProvenance(refs: readonly string[], assets: readonly CreditAsset[]): string[] {
  const by = new Map(assets.map((a) => [a.ref, a]));
  return refs.filter((r) => {
    const a = by.get(r);
    return !a || !hasProvenance(a);
  });
}

function groupOf(a: CreditAsset): CreditGroup {
  const origin = str(a.source.origin).toLowerCase();
  const lic = str(a.source.license).toUpperCase();
  const kind = a.kind.toLowerCase();
  if (/gemini|elevenlabs|\bai\b/.test(origin)) return 'dich_vu_ai';
  if (/osm|openstreetmap|dem|srtm|copernicus/.test(origin) || kind === 'map') return 'ban_do';
  if (/audio|sound|sfx|music|am_thanh|ambience/.test(kind)) return 'am_thanh';
  if (/material|texture|hdri|vat_lieu/.test(kind)) return 'vat_lieu';
  if (/model|mesh|prop|tree|building|character|animal|glb|mo_hinh/.test(kind)) return 'mo_hinh';
  if (lic === 'MIT' || kind === 'code') return 'ma_nguon';
  return 'khac';
}

/** Credit tự sinh (FR-AST-30): asset dùng trong bản + nguồn địa hình thật của world.json. Thứ tự tất định. */
export function buildCredits(assets: readonly CreditAsset[], data: Readonly<Record<string, unknown>> = {}): Credits {
  const out: Credits = {};
  const add = (g: CreditGroup, it: CreditItem) => (out[g] ??= []).push(it);
  const world = data['world.json'] as { source?: unknown } | undefined;
  if (world?.source === 'real' || world?.source === 'mixed')
    add('ban_do', {
      name: 'Dữ liệu bản đồ OpenStreetMap',
      author: 'OpenStreetMap contributors',
      license: 'ODbL 1.0',
      url: 'https://www.openstreetmap.org/copyright',
    });
  for (const a of [...assets].sort((x, y) => x.ref.localeCompare(y.ref)))
    add(groupOf(a), {
      name: a.name,
      license: str(a.source.license) || '?',
      ref: a.ref,
      ...(str(a.source.author) ? { author: str(a.source.author) } : {}),
      ...(str(a.source.url) ? { url: str(a.source.url) } : {}),
    });
  return out;
}

/** Ngày hết hạn link (AC-08-06): null = không hạn. */
export function linkExpiry(now: number, ttl: LinkTtl): number | null {
  return ttl === null ? null : now + ttl * 86_400_000;
}

/** Link còn hiệu lực ở thời điểm now (PSC-WEB-09 play). */
export function linkActive(l: { revokedAt: number | null; expiresAt: number | null }, now: number): boolean {
  return l.revokedAt === null && (l.expiresAt === null || l.expiresAt > now);
}
