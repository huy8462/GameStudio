// Khác biệt giữa hai phiên bản theo đối tượng (FR-WEB-32; PSC-WEB-07 diff; EP-WEB-26 ObjectDiff[]). T-0076.
// Mảng mà phần tử có 'id' → so theo id (thêm/xoá/đổi + danh sách trường đổi); còn lại so theo JSON Pointer ở lá.
import { canonicalize, type Json } from '@gamestudio/schema';
import type { ObjectDiff } from '@gamestudio/web-shared';

const MAX = 2000;
const esc = (k: string) => k.replace(/~/g, '~0').replace(/\//g, '~1');
const same = (a: unknown, b: unknown) => canonicalize(a as Json) === canonicalize(b as Json);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const idOf = (v: unknown): string | undefined => (isObj(v) && typeof v['id'] === 'string' ? v['id'] : undefined);

export function diffData(a: Record<string, unknown>, b: Record<string, unknown>): ObjectDiff[] {
  const out: ObjectDiff[] = [];
  const push = (x: ObjectDiff) => {
    if (out.length < MAX) out.push(x);
  };

  const walk = (file: string, ptr: string, x: unknown, y: unknown): void => {
    if (same(x, y)) return;
    if (Array.isArray(x) && Array.isArray(y) && [...x, ...y].every((e) => idOf(e) !== undefined)) {
      const mx = new Map(x.map((e) => [idOf(e) as string, e]));
      const my = new Map(y.map((e) => [idOf(e) as string, e]));
      for (const [id, e] of mx) if (!my.has(id)) push({ file, kind: 'remove', pointer: ptr, id, before: e });
      for (const [id, e] of my) {
        const old = mx.get(id);
        if (old === undefined) push({ file, kind: 'add', pointer: ptr, id, after: e });
        else if (!same(old, e)) {
          const o = old as Record<string, unknown>;
          const n = e as Record<string, unknown>;
          const fields = [...new Set([...Object.keys(o), ...Object.keys(n)])].filter((k) => !same(o[k], n[k])).sort();
          push({ file, kind: 'change', pointer: ptr, id, fields });
        }
      }
      return;
    }
    if (isObj(x) && isObj(y)) {
      for (const k of [...new Set([...Object.keys(x), ...Object.keys(y)])].sort()) {
        const p = `${ptr}/${esc(k)}`;
        if (!(k in y)) push({ file, kind: 'remove', pointer: p, before: x[k] });
        else if (!(k in x)) push({ file, kind: 'add', pointer: p, after: y[k] });
        else walk(file, p, x[k], y[k]);
      }
      return;
    }
    push({ file, kind: 'change', pointer: ptr, before: x, after: y });
  };

  for (const f of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (!(f in b)) push({ file: f, kind: 'remove', pointer: '' });
    else if (!(f in a)) push({ file: f, kind: 'add', pointer: '' });
    else walk(f, '', a[f], b[f]);
  }
  return out;
}
