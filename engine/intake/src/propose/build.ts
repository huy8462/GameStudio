// buildProposal (DDD-01 PSC-INT-07 phần sau lời gọi mô hình): ProposeOutput → ChangeProposal ChoDuyet. Thuần. T-0082.
import type { GameDataFiles } from '../types.js';
import { checkOps, isMajor } from './ops.js';
import type { BriefUpdate, ChangeProposal, ImpactFn, ProposeOutput } from './types.js';

export function buildProposal(i: {
  id: string;
  gameId: string;
  baseVersion: number;
  request: string;
  out: ProposeOutput;
  data: GameDataFiles;
  impactOf: ImpactFn;
  briefVersion?: number;
  /** Giới hạn tiền tố cho tác vụ hẹp (vd viết nháp thoại chỉ chạm dialogue/ và entities/npc/). */
  only?: readonly string[];
}): ChangeProposal {
  const raw = (i.out.ops ?? []).filter(
    (o) => !i.only || o.patch.every((p) => i.only?.some((x) => p.path.startsWith(x))),
  );
  const dropped = (i.out.ops ?? []).filter((o) => !raw.includes(o));
  const { ops, rejected } = checkOps(i.data, raw, i.impactOf);
  for (const d of dropped) rejected.push({ label: d.label, reason: 'path', detail: 'ngoài phạm vi tác vụ' });
  const changes = i.out.briefChanges ?? [];
  const major = isMajor(
    ops,
    changes.map((c) => c.field),
  );
  const briefUpdate: BriefUpdate | undefined =
    changes.length > 0 && i.briefVersion !== undefined
      ? {
          fromVersion: i.briefVersion,
          changes: changes.map((c) => ({ field: c.field, old: c.old ?? null, new: c.new })),
          major,
        }
      : undefined;
  return {
    id: i.id,
    gameId: i.gameId,
    baseVersion: i.baseVersion,
    request: i.request.slice(0, 4000),
    summary: (i.out.summary ?? i.out.text).slice(0, 200),
    ops,
    rejectedOps: rejected,
    impact: i.impactOf(ops.flatMap((o) => o.patch.map((p) => p.path))),
    major,
    ...(briefUpdate ? { briefUpdate } : {}),
    status: 'ChoDuyet',
  };
}
