// DTO đề xuất thay đổi cho SCR-INT-01 (DTO-INT-08 bản xem; FR-WEB-12, FR-INT-24…26, 33) và khoá sửa (FR-WEB-24). T-0083.

export interface ImpactView {
  runtimeOnly: boolean;
  buildSteps: string[];
  zones: string[];
  estimateMinutes: number;
}

export interface PatchOpView {
  op: 'add' | 'remove' | 'replace' | 'move' | 'copy' | 'test';
  path: string;
  from?: string;
  value?: unknown;
}

export interface ProposalOpView {
  opId: string;
  kind: 'them' | 'sua' | 'xoa';
  target: { file: string; objectId?: string };
  label: string;
  dependsOn: string[];
  impact: ImpactView;
  patch: PatchOpView[];
}

export type ProposalStatusView = 'ChoDuyet' | 'DaDuyet' | 'DuyetMotPhan' | 'DaBo' | 'HetHan';

export interface ProposalView {
  id: string;
  gameId: string;
  task: 'propose' | 'dialogue_draft';
  msgId: string | null;
  baseVersion: number;
  request: string;
  summary: string;
  ops: ProposalOpView[];
  rejectedOps: { label: string; reason: string; detail: string }[];
  impact: ImpactView;
  major: boolean;
  briefUpdate?: { fromVersion: number; changes: { field: string; old: unknown; new: unknown }[]; major: boolean };
  status: ProposalStatusView;
  decidedBy?: string | null;
  decidedAt?: string | null;
  appliedOps?: string[] | null;
  appliedVersion?: number | null;
  createdAt: string;
}

export interface LockStateView {
  held: boolean;
  mine: boolean;
  holder?: { userId: string; name: string };
  acquiredAt?: string;
  heartbeatS: number;
}

/** Dòng nhãn ảnh hưởng (UIUX-03 WF-INT-01): "Áp ngay" hoặc "Cần build <bước>, zone, ~phút". */
export function impactLabel(i: ImpactView): string {
  if (i.runtimeOnly) return 'Áp ngay';
  const zones = i.zones.length > 0 ? `, zone ${i.zones.join(', ')}` : '';
  return `Cần build ${i.buildSteps.join(', ')}${zones}, khoảng ${i.estimateMinutes} phút`;
}
