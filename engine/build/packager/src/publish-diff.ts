// T-0032 (MOD-CLI-10 publish-diff.ts, PSC-CLI-08 ALG-CLI-08; FR-CLI-12; DTO-RTM-03 changes[]; CFG-CLI-02 ≤ 200 mục).
// So dữ liệu game hai lần xuất bản theo (tệp, đối tượng): đối tượng = phần tử có `id` trong mảng cấp 1 của tệp
// (objectId '<khoá>/<id>'), còn lại của tệp là một đối tượng objectId ''. fields = khoá cấp 1 khác nhau.
import { canonicalize } from '@gamestudio/schema';

export interface PublishChange {
  kind: 'them' | 'sua' | 'xoa';
  file: string;
  objectId: string;
  fields: string[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
// So dạng chuẩn RFC 8785: bản chụp đã chuẩn hoá (khoá sắp), dữ liệu đọc từ tệp thì không.
const same = (a: unknown, b: unknown): boolean =>
  a === undefined || b === undefined ? a === b : canonicalize(a) === canonicalize(b);

/** Mảng các object đều có id chuỗi (vd zones, timeOfDay, npc) → coi là danh sách đối tượng. */
const isIdList = (v: unknown): v is Obj[] =>
  Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && typeof x['id'] === 'string');

/** Tách một tệp thành các đối tượng {objectId: object}. */
export function objectsOf(doc: unknown): Map<string, Obj> {
  const out = new Map<string, Obj>();
  if (!isObj(doc)) {
    out.set('', { value: doc });
    return out;
  }
  const rest: Obj = {};
  for (const [k, v] of Object.entries(doc)) {
    if (isIdList(v)) for (const o of v) out.set(`${k}/${String(o['id'])}`, o);
    else rest[k] = v;
  }
  out.set('', rest);
  return out;
}

const diffFields = (a: Obj, b: Obj): string[] =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !same(a[k], b[k])).sort();

export function diffPublish(
  prev: Readonly<Record<string, unknown>>,
  cur: Readonly<Record<string, unknown>>,
  max = 200,
): { changes: PublishChange[]; more: number } {
  const all: PublishChange[] = [];
  for (const file of [...new Set([...Object.keys(prev), ...Object.keys(cur)])].sort()) {
    const a = file in prev ? objectsOf(prev[file]) : new Map<string, Obj>();
    const b = file in cur ? objectsOf(cur[file]) : new Map<string, Obj>();
    for (const id of [...new Set([...a.keys(), ...b.keys()])].sort()) {
      const x = a.get(id);
      const y = b.get(id);
      if (x === undefined && y !== undefined) {
        if (id !== '' || Object.keys(y).length > 0) all.push({ kind: 'them', file, objectId: id, fields: [] });
      } else if (x !== undefined && y === undefined) {
        if (id !== '' || Object.keys(x).length > 0) all.push({ kind: 'xoa', file, objectId: id, fields: [] });
      } else if (x !== undefined && y !== undefined) {
        const f = diffFields(x, y);
        if (f.length > 0) all.push({ kind: 'sua', file, objectId: id, fields: f });
      }
    }
  }
  return { changes: all.slice(0, max), more: Math.max(0, all.length - max) };
}
