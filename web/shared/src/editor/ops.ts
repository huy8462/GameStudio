// Thao tác editor (DTO-WEB-08 OpGroup; FR-WEB-26 hoàn tác ≥ 50 bước; QT-WEB-04 editor chỉ đọc/ghi JSON dữ liệu).
// Con trỏ: tệp là đoạn đầu ('/' trong tên tệp thoát '~1'). T-0084.
import { applyPatch, invertPatch, type Json, type JsonPatchOp } from '@gamestudio/schema';

export type { JsonPatchOp };
export type Doc = Record<string, unknown>;

export interface OpGroup {
  ops: JsonPatchOp[];
  inverse: JsonPatchOp[];
  label: string;
  at: number;
}

const esc = (k: string): string => k.replace(/~/g, '~0').replace(/\//g, '~1');

/** ptr('entities/npc/a.json', 'schedule', 0) → '/entities~1npc~1a.json/schedule/0'. */
export function ptr(file: string, ...keys: (string | number)[]): string {
  return [file, ...keys].map((k) => `/${esc(String(k))}`).join('');
}

export function fileOfPtr(p: string): string {
  return (p.split('/')[1] ?? '').replace(/~1/g, '/').replace(/~0/g, '~');
}

export function getAt(doc: unknown, p: string): unknown {
  let cur: unknown = doc;
  for (const raw of p.split('/').slice(1)) {
    const k = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

/** Đặt giá trị: 'add' (tạo hoặc thay khoá object), 'remove' khi value === undefined. */
export function setOp(p: string, value: unknown): JsonPatchOp {
  return value === undefined ? { op: 'remove', path: p } : { op: 'add', path: p, value };
}

/** Dựng nhóm thao tác có patch đảo (theo doc hiện tại). Ném lỗi nếu ops không áp được. */
export function group(doc: Doc, ops: JsonPatchOp[], label: string, at: number): OpGroup {
  return { ops, inverse: invertPatch(doc as Json, ops), label, at };
}

export function apply(doc: Doc, ops: readonly JsonPatchOp[]): Doc {
  const r = applyPatch(doc as Json, ops);
  if (!r.ok) throw new Error(r.error.message);
  return r.value.doc as Doc;
}

/** Kiểm schema phía trình duyệt trước khi lưu (FR-WEB-28: cùng bộ kiểm SRS-04 FR-RTM-01): trả trường lỗi đầu tiên. */
export function firstSchemaError(doc: Doc, ops: readonly JsonPatchOp[]): string | null {
  const r = applyPatch(doc as Json, ops, { validate: true });
  if (r.ok) return null;
  if (r.error.code === 'patch') return `op ${r.error.opIndex}: ${r.error.message}`;
  const [f, e] = Object.entries(r.error.errors)[0] ?? ['', []];
  return `${f}${e[0]?.instancePath ?? ''} ${e[0]?.message ?? ''}`.trim();
}
