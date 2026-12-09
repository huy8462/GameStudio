// Kiểm thao tác đề xuất (DDD-01 PSC-INT-07 vòng kiểm op, computeDependsOn, major). T-0082; FR-INT-23…26, FR-WEB-47.
import { applyPatch, type Json, type JsonPatchOp } from '@gamestudio/schema';

import type { GameDataFiles } from '../types.js';
import type { ChangeProposal, ImpactFn, ProposalOp, RawOp, RejectReason } from './types.js';

/** Tiền tố được phép (FR-WEB-47: cấm scripts/ và mọi tệp khác). */
export const ALLOWED_PREFIXES = ['/game.json', '/world.json', '/entities~1', '/dialogue~1'] as const;
/** Con trỏ làm đổi thể loại/góc nhìn/tính năng (FR-INT-26). */
export const MAJOR_POINTERS = ['/game.json/features', '/game.json/camera', '/game.json/orientation'] as const;
export const MAJOR_BRIEF_FIELDS = ['genre', 'artStyle', 'era', 'camera', 'features'] as const;

const pathOk = (p: string): boolean =>
  ALLOWED_PREFIXES.some((x) => p === x || p.startsWith(`${x}/`) || (x.endsWith('~1') && p.startsWith(x))) &&
  !p.split('/').includes('..');

const fileOf = (p: string): string => (p.split('/')[1] ?? '').replace(/~1/g, '/').replace(/~0/g, '~');

/** Id mà op thêm vào: tệp mới (tên tệp không đuôi) và phần tử mảng có id. */
function addedIds(op: RawOp, before: GameDataFiles): string[] {
  const ids: string[] = [];
  for (const p of op.patch) {
    if (p.op !== 'add') continue;
    const segs = p.path.split('/');
    if (segs.length === 2 && !(fileOf(p.path) in before)) {
      const base = fileOf(p.path).split('/').pop() ?? '';
      ids.push(base.replace(/\.json$/, ''));
    }
    const v = p.value as { id?: unknown } | undefined;
    if (v && typeof v === 'object' && typeof v.id === 'string') ids.push(v.id);
  }
  return [...new Set(ids)];
}

function mentions(op: RawOp, id: string): boolean {
  const re = new RegExp(`(^|[^a-z0-9-])${id.replace(/[-]/g, '\\-')}([^a-z0-9-]|$)`);
  return op.patch.some(
    (p) => re.test(p.path.replace(/~1/g, '/')) || ('value' in p && re.test(JSON.stringify(p.value ?? null))),
  );
}

/** Tham chiếu chéo tối thiểu: dialogue.npc → entities/npc, npc.dialogue → dialogue/. Trả tệp đích còn thiếu. */
export function missingRefs(doc: GameDataFiles, files: readonly string[]): string[] {
  const miss: string[] = [];
  for (const f of files) {
    const v = doc[f] as Record<string, unknown> | undefined;
    if (!v) continue;
    const npc = f.startsWith('dialogue/') && typeof v['npc'] === 'string' ? `entities/npc/${v['npc']}.json` : null;
    const dlg =
      f.startsWith('entities/npc/') && typeof v['dialogue'] === 'string' ? `dialogue/${v['dialogue']}.json` : null;
    for (const t of [npc, dlg]) if (t && !(t in doc)) miss.push(t);
  }
  return miss;
}

export interface CheckedOps {
  ops: ProposalOp[];
  rejected: { label: string; reason: RejectReason; detail: string }[];
}

/** Áp lần lượt trên bản chạy; op lỗi bị loại (không làm hỏng các op sau). */
export function checkOps(data: GameDataFiles, raw: readonly RawOp[], impactOf: ImpactFn): CheckedOps {
  const ops: ProposalOp[] = [];
  const rejected: CheckedOps['rejected'] = [];
  const added: { opId: string; ids: string[] }[] = [];
  const forward: { op: ProposalOp; file: string }[] = [];
  let doc = data as Json;
  raw.forEach((r, i) => {
    const reject = (reason: RejectReason, detail: string) => {
      rejected.push({ label: r.label, reason, detail: detail.slice(0, 200) });
    };
    if (r.patch.length === 0) return reject('empty', 'không có thay đổi');
    const bad = r.patch.find((p) => !pathOk(p.path) || ('from' in p && !pathOk(p.from)));
    if (bad) return reject('path', bad.path);
    const res = applyPatch(doc, r.patch, { validate: true });
    if (!res.ok) {
      if (res.error.code === 'patch') return reject('patch', res.error.message);
      const [f, e] = Object.entries(res.error.errors)[0] ?? ['', []];
      return reject('schema', `${f}${e[0]?.instancePath ?? ''} ${e[0]?.message ?? ''}`.trim());
    }
    const next = res.value.doc as GameDataFiles;
    const files = res.value.touchedFiles.map((f) => f.replace(/~1/g, '/').replace(/~0/g, '~'));
    // Đích còn thiếu chấp nhận được nếu một op sau tạo ra nó (thứ tự do mô hình chọn).
    const later = new Set(raw.slice(i + 1).flatMap((o) => o.patch.map((p) => fileOf(p.path))));
    const miss = missingRefs(next, files);
    const hard = miss.filter((t) => !later.has(t));
    if (hard.length > 0) return reject('ref', `thiếu ${hard[0] as string}`);
    const opId = `op${ops.length + 1}`;
    const op: ProposalOp = {
      opId,
      kind: r.kind,
      target: { file: files[0] ?? '', ...(r.objectId ? { objectId: r.objectId } : {}) },
      label: r.label.slice(0, 120),
      patch: r.patch,
      dependsOn: added.filter((a) => a.ids.some((id) => mentions(r, id))).map((a) => a.opId),
      impact: impactOf(r.patch.map((p) => p.path)),
    };
    ops.push(op);
    for (const t of miss) forward.push({ op, file: t });
    added.push({ opId, ids: addedIds(r, doc as GameDataFiles) });
    doc = next as Json;
  });
  for (const f of forward) {
    const prov = ops.find((o) => o !== f.op && o.patch.some((p) => fileOf(p.path) === f.file));
    if (prov && !f.op.dependsOn.includes(prov.opId)) f.op.dependsOn.push(prov.opId);
  }
  return { ops, rejected };
}

export function isMajor(ops: readonly { patch: readonly JsonPatchOp[] }[], briefFields: readonly string[]): boolean {
  const ptr = ops.some((o) =>
    o.patch.some((p) => MAJOR_POINTERS.some((m) => p.path === m || p.path.startsWith(`${m}/`))),
  );
  return ptr || briefFields.some((f) => MAJOR_BRIEF_FIELDS.some((m) => f === m || f.startsWith(`${m}.`)));
}

/** Đóng theo phụ thuộc: chọn op con thì kéo theo op cha (FR-INT-25). */
export function closure(p: Pick<ChangeProposal, 'ops'>, ids: readonly string[]): string[] {
  const want = new Set(ids);
  let grew = true;
  while (grew) {
    grew = false;
    for (const o of p.ops)
      if (want.has(o.opId))
        for (const d of o.dependsOn)
          if (!want.has(d)) {
            want.add(d);
            grew = true;
          }
  }
  return p.ops.filter((o) => want.has(o.opId)).map((o) => o.opId);
}
