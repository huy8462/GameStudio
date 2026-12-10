// DTO-INT-08 ChangeProposal, DTO-INT-11, DTO-INT-15 (SCH-INT-06, SCH-INT-09; FR-INT-23…26, 33). T-0082.
import type { ImpactResult, JsonPatchOp } from '@gamestudio/schema';

export type OpKind = 'them' | 'sua' | 'xoa';
export type ProposalStatus = 'ChoDuyet' | 'DaDuyet' | 'DuyetMotPhan' | 'DaBo' | 'HetHan';

/** Thao tác do mô hình trả (chưa kiểm). */
export interface RawOp {
  kind: OpKind;
  file: string;
  objectId?: string;
  label: string;
  patch: JsonPatchOp[];
}

export interface ProposalOp {
  opId: string;
  kind: OpKind;
  target: { file: string; objectId?: string };
  label: string;
  /** Con trỏ tương đối gốc data/ (tệp là đoạn đầu, '/' thoát thành '~1'). */
  patch: JsonPatchOp[];
  dependsOn: string[];
  impact: ImpactResult;
}

export interface BriefChange {
  field: string;
  old: unknown;
  new: unknown;
}

export interface BriefUpdate {
  fromVersion: number;
  changes: BriefChange[];
  major: boolean;
}

export type RejectReason = 'path' | 'patch' | 'schema' | 'ref' | 'empty';

export interface ChangeProposal {
  id: string;
  gameId: string;
  baseVersion: number;
  request: string;
  summary: string;
  ops: ProposalOp[];
  rejectedOps: { label: string; reason: RejectReason; detail: string }[];
  impact: ImpactResult;
  major: boolean;
  briefUpdate?: BriefUpdate;
  status: ProposalStatus;
  decidedBy?: string;
  decidedAt?: string;
  appliedOps?: string[];
  appliedVersion?: number;
}

/** Đầu ra mô hình (task 'propose', outputSchema PROPOSE_OUTPUT_SCHEMA). */
export interface ProposeOutput {
  kind: 'question' | 'change' | 'other';
  text: string;
  summary?: string;
  ops?: RawOp[];
  briefChanges?: BriefChange[];
}

export type ImpactFn = (pointers: readonly string[]) => ImpactResult;
