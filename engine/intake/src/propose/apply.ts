// applyProposal (DDD-01 PSC-INT-08, ALG-INT-08; FR-INT-25, 26): áp các op đã chọn (đóng theo phụ thuộc) theo thứ tự
// đề xuất, kiểm schema + tham chiếu trên toàn bộ tệp bị chạm. Thuần; tầng web ghi phiên bản trong giao dịch. T-0082.
import { applyPatch, type Json, type JsonPatchOp } from '@gamestudio/schema';

import type { GameDataFiles } from '../types.js';
import { closure, missingRefs } from './ops.js';
import type { ChangeProposal, ProposalStatus } from './types.js';

export type ApplyError =
  | { code: 'ERR-INT-07'; latestVersion: number }
  | { code: 'ERR-INT-05'; field: string; message: string }
  | { code: 'decided'; status: ProposalStatus };

export interface ApplyOutcome {
  doc: GameDataFiles;
  patch: JsonPatchOp[];
  appliedOps: string[];
  status: 'DaDuyet' | 'DuyetMotPhan';
  /** Op được kéo thêm vì phụ thuộc (báo lại giao diện). */
  pulledIn: string[];
}

export function applyProposal(
  p: Pick<ChangeProposal, 'ops' | 'status' | 'baseVersion'>,
  opIds: readonly string[] | 'all',
  data: GameDataFiles,
  latestVersion: number,
): { ok: true; value: ApplyOutcome } | { ok: false; error: ApplyError } {
  if (p.status !== 'ChoDuyet') return { ok: false, error: { code: 'decided', status: p.status } };
  if (p.baseVersion !== latestVersion) return { ok: false, error: { code: 'ERR-INT-07', latestVersion } };
  const want = opIds === 'all' ? p.ops.map((o) => o.opId) : opIds.filter((id) => p.ops.some((o) => o.opId === id));
  if (want.length === 0)
    return { ok: false, error: { code: 'ERR-INT-05', field: '/opIds', message: 'chưa chọn thao tác' } };
  const chosen = closure(p, want);
  const patch = p.ops.filter((o) => chosen.includes(o.opId)).flatMap((o) => o.patch);
  const r = applyPatch(data as Json, patch, { validate: true });
  if (!r.ok) {
    if (r.error.code === 'patch')
      return { ok: false, error: { code: 'ERR-INT-05', field: `op ${r.error.opIndex}`, message: r.error.message } };
    const [f, e] = Object.entries(r.error.errors)[0] ?? ['', []];
    return {
      ok: false,
      error: { code: 'ERR-INT-05', field: `${f}${e[0]?.instancePath ?? ''}`, message: e[0]?.message ?? '' },
    };
  }
  const doc = r.value.doc as GameDataFiles;
  const miss = missingRefs(
    doc,
    r.value.touchedFiles.map((f) => f.replace(/~1/g, '/').replace(/~0/g, '~')),
  );
  if (miss.length > 0)
    return { ok: false, error: { code: 'ERR-INT-05', field: miss[0] as string, message: 'tham chiếu thiếu' } };
  return {
    ok: true,
    value: {
      doc,
      patch,
      appliedOps: chosen,
      status: chosen.length === p.ops.length ? 'DaDuyet' : 'DuyetMotPhan',
      pulledIn: chosen.filter((id) => !want.includes(id)),
    },
  };
}
