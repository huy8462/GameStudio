// T-0044 (PSC-AST-14 duyệt; FR-AST-31…35; DTO-AST-08; ERR-AST-08; AC-03-06). Vòng đời duyệt asset trong registry:
// Nhap --(có turntable 4 góc)--> ChoDuyet --approve--> DaDuyet (highRisk: cần 2 lần approve ở 2 vòng) | --reject--> BiTuChoi
// (bắt buộc reasonCode). Duyệt lô (FR-AST-35): mọi bản ChoDuyet cùng recipe với một bản đã DaDuyet, không highRisk,
// một quyết định cho cả lô (scope 'batch'), kèm ảnh lưới.
import { readRegistry, writeRegistry, type AssetRecord } from './registry.js';

export type ReasonCode = 'lech_phong_cach' | 'vuot_ngan_sach' | 'loi_hinh' | 'khac';
export interface Decision {
  decision: 'approve' | 'reject';
  by: string;
  at: string;
  reasonCode?: ReasonCode;
  reason?: string;
}

export type ReviewResult = { ok: true; records: AssetRecord[] } | { ok: false; code: string; message: string };

const key = (a: AssetRecord): string => `${a.id}@${a.version}`;

function find(reg: AssetRecord[], ref: string): AssetRecord | undefined {
  const [id, v] = ref.split('@');
  const all = reg.filter((a) => a.id === id).sort((a, b) => b.version - a.version);
  return v === undefined ? all[0] : all.find((a) => a.version === Number(v));
}

/** Gửi duyệt: cần turntable đủ 4 góc (FR-AST-31) và không Fail ngân sách (FR-AST-32). */
export function submit(assetsDir: string, ref: string): ReviewResult {
  const reg = readRegistry(assetsDir);
  const a = find(reg, ref);
  if (!a) return { ok: false, code: 'ERR-AST-08', message: `không có asset ${ref}` };
  if (a.status !== 'Nhap' && a.status !== 'BiTuChoi')
    return { ok: false, code: 'ERR-AST-08', message: `${key(a)} đang ${a.status}` };
  if ((a.files.turntable?.length ?? 0) < 4)
    return { ok: false, code: 'ERR-AST-08', message: 'chưa có turntable 4 góc' };
  if (a.budgetCheck.result === 'fail') return { ok: false, code: 'ERR-AST-08', message: 'vượt ngân sách (Fail)' };
  a.status = 'ChoDuyet';
  writeRegistry(assetsDir, reg);
  return { ok: true, records: [a] };
}

function apply(a: AssetRecord, d: Decision, scope: 'one' | 'batch'): void {
  const round = (a.reviews?.length ?? 0) + 1;
  a.reviews = [
    ...(a.reviews ?? []),
    {
      round,
      decision: d.decision,
      by: d.by,
      at: d.at,
      ...(d.reason || d.reasonCode ? { reason: `${d.reasonCode ?? 'khac'}: ${d.reason ?? ''}`.trim() } : {}),
      ...(scope === 'batch' ? { scope } : {}),
    } as NonNullable<AssetRecord['reviews']>[number],
  ];
  if (d.decision === 'reject') a.status = 'BiTuChoi';
  else {
    const approvals = a.reviews.filter((r) => r.decision === 'approve').length;
    a.status = a.highRisk && approvals < 2 ? 'ChoDuyet' : 'DaDuyet';
  }
}

export function review(assetsDir: string, ref: string, d: Decision): ReviewResult {
  const reg = readRegistry(assetsDir);
  const a = find(reg, ref);
  if (!a) return { ok: false, code: 'ERR-AST-08', message: `không có asset ${ref}` };
  if (a.status !== 'ChoDuyet')
    return { ok: false, code: 'ERR-AST-08', message: `${key(a)} không ở ChoDuyet (${a.status})` };
  if (d.decision === 'reject' && !d.reasonCode)
    return { ok: false, code: 'ERR-AST-08', message: 'từ chối cần reasonCode' };
  apply(a, d, 'one');
  writeRegistry(assetsDir, reg);
  return { ok: true, records: [a] };
}

/** FR-AST-35: duyệt lô biến thể của recipe đã có bản DaDuyet; bỏ qua highRisk (vẫn duyệt riêng 2 vòng). */
export function reviewBatch(assetsDir: string, recipeRef: string, d: Decision): ReviewResult {
  const reg = readRegistry(assetsDir);
  const same = reg.filter((a) => a.recipeRef === recipeRef);
  if (!same.some((a) => a.status === 'DaDuyet'))
    return { ok: false, code: 'ERR-AST-08', message: `recipe ${recipeRef} chưa có bản đã duyệt: duyệt một bản trước` };
  const batch = same.filter((a) => a.status === 'ChoDuyet' && !a.highRisk);
  if (batch.length === 0) return { ok: false, code: 'ERR-AST-08', message: 'không có bản ChoDuyet trong lô' };
  if (d.decision === 'reject' && !d.reasonCode)
    return { ok: false, code: 'ERR-AST-08', message: 'từ chối cần reasonCode' };
  for (const a of batch) apply(a, d, 'batch');
  writeRegistry(assetsDir, reg);
  return { ok: true, records: batch };
}
