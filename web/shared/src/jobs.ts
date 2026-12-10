// DTO job, phiên bản, thông báo, tiến độ dùng chung api ↔ app ↔ worker (MOD-WEB-01; IF-WEB-04; DTO-WEB-05, 06, 08, 13…16;
// FR-WEB-14, 31, 40, 50). T-0074.
export const JOB_TYPES = ['build', 'qa', 'bake', 'asset', 'publish', 'export', 'import', 'purge', 'upgrade'] as const;
export type JobType = (typeof JOB_TYPES)[number];
export type JobStatus = 'Cho' | 'DangChay' | 'Xong' | 'Loi' | 'DaHuy';
export type JobResult = 'ok' | 'fail_data' | 'fail_env' | 'cancelled';
export type TierId = 'thap' | 'vua' | 'cao' | 'toi_da';
export const TIER_IDS: readonly TierId[] = ['thap', 'vua', 'cao', 'toi_da'];

/** Loại job người dùng tạo qua EP-WEB-16 ở W2 (publish/export/import/asset: W3–W4; upgrade: EP-WEB-54; purge: lịch). */
export const USER_JOB_TYPES = ['build', 'qa', 'bake'] as const;
/** Khe nặng/nhẹ của worker (PSC-WEB-03). */
export const HEAVY_JOBS: readonly JobType[] = ['build', 'bake', 'asset', 'upgrade'];
export const LIGHT_JOBS: readonly JobType[] = ['qa', 'publish', 'export', 'import', 'purge'];

export interface JobParams {
  zone?: string;
  tier?: TierId;
  stale?: boolean;
  skipBake?: boolean;
  baseVersion?: number;
  /** W4 publish: xuất bản kể cả khi QA "chưa đạt" (FR-WEB-37); credits dựng ở api (FR-AST-30). */
  acceptNotMet?: boolean;
  credits?: unknown;
  /** W4 export: phiên bản dữ liệu xuất (mặc định head). */
  exportVersion?: number;
}

/** Trạng thái từng bước (FR-WEB-14): chờ, đang chạy %, xong, lỗi. */
export interface JobStepProgress {
  step: string;
  zone: string | null;
  state: 'cho' | 'chay' | 'xong' | 'loi' | 'cache';
  pct: number;
}

export interface JobProgress {
  pct?: number;
  etaS?: number;
  current?: string;
  steps?: JobStepProgress[];
}

/** DTO-WEB-05 JobView. */
export interface JobView {
  id: string;
  gameId: string;
  type: JobType;
  params: JobParams;
  status: JobStatus;
  result: JobResult | null;
  progress: JobProgress;
  attempt: number;
  estimateS: number;
  dataVersion: number;
  requestedBy: string;
  error: string | null;
  cacheHits: number;
  hasOutput: boolean;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface CreateJobReq {
  type: JobType;
  zone?: string;
  tier?: TierId;
  stale?: boolean;
  dryRun?: boolean;
  skipBake?: boolean;
}

export interface DryRunRes {
  steps: { step: string; zone: string | null; tier: TierId | null; reason: string; estS: number }[];
  estimateMinutes: number;
}

/** IF-WEB-04: dữ liệu worker nhận (snapshotRef chứa {data, brief}). */
export interface JobSnapshot {
  gameId: string;
  dataVersion: number;
  data: Record<string, unknown>;
  brief: { n: number; md: string; brief: unknown; confirmed: boolean } | null;
}

export interface VersionView {
  n: number;
  authorId: string | null;
  at: string;
  source: 'chat' | 'editor' | 'json' | 'restore' | 'import' | 'upgrade';
  summary: string;
  dataHash: string;
  name: string | null;
  starred: boolean;
}

/** ObjectDiff (EP-WEB-26): khác biệt theo đối tượng (mảng có id) hoặc theo JSON Pointer. */
export interface ObjectDiff {
  file: string;
  kind: 'add' | 'remove' | 'change';
  pointer: string;
  id?: string;
  fields?: string[];
  before?: unknown;
  after?: unknown;
}

export interface NotificationView {
  id: string;
  kind: string;
  gameId: string | null;
  payload: Record<string, unknown>;
  count: number;
  read: boolean;
  createdAt: string;
}

export interface AnnouncementView {
  id: string;
  text: string;
  level: 'ThongTin' | 'CanhBao';
  showFrom: string;
  showUntil: string;
}

/** OIU-WEB-04 / SCR-WEB-03: sử dụng của tôi so hạn mức. */
export interface MyUsage {
  day: string;
  ai: { usedUsd: number; limitUsd: number; selfPaidUsd: number };
  jobs: { active: number; limit: number };
  storage: { bytes: number; limitBytes: number };
  games: { count: number; limit: number };
  warn: ('ai' | 'jobs' | 'storage' | 'games')[];
}
