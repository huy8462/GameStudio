// Lược đồ CSDL phần W2 (MOD-WEB-18; DDD-08 §4.2 TBL-WEB-06, 13…16, 27, 29, 30, 32, 33, 35, 36; T-0073, CR-14).
// Lệch có chủ đích (CR-14): hàng đợi job nằm ngay trên bảng jobs (ADR-039 thay pg-boss): thêm run_after, cancel_requested,
// lease_until; bỏ boss_id. Build xong ghi output_ref (khoá kho đối tượng) để khung xem trước nạp bản mới nhất (FR-WEB-16).
import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  varchar,
} from 'drizzle-orm/pg-core';

const ts = (n: string) => timestamp(n, { withTimezone: true, mode: 'date' });

/** TBL-WEB-06: bản mới nhất (đọc nhanh). */
export const gameHeads = pgTable('game_heads', {
  gameId: text('game_id').primaryKey(),
  version: integer('version').notNull(),
  data: jsonb('data').notNull(),
  dataHash: text('data_hash').notNull(),
  bytes: integer('bytes').notNull().default(0),
  /** Số byte patch dồn từ mốc full gần nhất (quyết định khi nào ghi full, PSC-WEB-04). */
  patchBytesSinceFull: integer('patch_bytes_since_full').notNull().default(0),
});

export const JOB_TYPES = ['build', 'qa', 'bake', 'asset', 'publish', 'export', 'import', 'purge', 'upgrade'] as const;
export const JOB_STATUS = ['Cho', 'DangChay', 'Xong', 'Loi', 'DaHuy'] as const;

/** TBL-WEB-13 (+ cột hàng đợi ADR-039). */
export const jobs = pgTable(
  'jobs',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id').notNull(),
    type: text('type', { enum: JOB_TYPES }).notNull(),
    params: jsonb('params').notNull().default({}),
    status: text('status', { enum: JOB_STATUS }).notNull().default('Cho'),
    result: text('result', { enum: ['ok', 'fail_data', 'fail_env', 'cancelled'] }),
    progress: jsonb('progress').notNull().default({}),
    requestedBy: text('requested_by').notNull(),
    workerId: text('worker_id'),
    attempt: integer('attempt').notNull().default(0),
    estimateS: integer('estimate_s').notNull().default(60),
    priority: integer('priority').notNull().default(50),
    dataVersion: integer('data_version').notNull(),
    dataHash: text('data_hash').notNull(),
    snapshotRef: text('snapshot_ref').notNull(),
    singletonKey: text('singleton_key'),
    cacheHits: integer('cache_hits').notNull().default(0),
    outputRef: text('output_ref'),
    error: text('error'),
    runAfter: ts('run_after').notNull().defaultNow(),
    leaseUntil: ts('lease_until'),
    cancelRequested: boolean('cancel_requested').notNull().default(false),
    retryOf: text('retry_of'),
    createdAt: ts('created_at').notNull().defaultNow(),
    startedAt: ts('started_at'),
    finishedAt: ts('finished_at'),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('jobs_game').on(t.gameId, t.createdAt),
    index('jobs_queue').on(t.status, t.priority, t.createdAt),
    index('jobs_active_user')
      .on(t.requestedBy)
      .where(sql`status in ('Cho','DangChay')`),
    check('jobs_status', sql`${t.status} in ('Cho','DangChay','Xong','Loi','DaHuy')`),
  ],
);

/** TBL-WEB-14. */
export const jobReports = pgTable(
  'job_reports',
  {
    jobId: text('job_id').notNull(),
    step: text('step').notNull(),
    report: jsonb('report').notNull(),
  },
  (t) => [primaryKey({ columns: [t.jobId, t.step] })],
);

/** TBL-WEB-15: kênh SSE (game:<id>, user:<id>, job:<id>); xoá > 1 giờ. */
export const eventsOutbox = pgTable(
  'events_outbox',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    channel: text('channel').notNull(),
    type: text('type').notNull(),
    payload: jsonb('payload').notNull(),
    at: ts('at').notNull().defaultNow(),
  },
  (t) => [index('outbox_channel').on(t.channel, t.id)],
);

/** TBL-WEB-16: quá 90 s không nhịp → coi như chết. */
export const workerStatus = pgTable('worker_status', {
  workerId: text('worker_id').primaryKey(),
  host: text('host').notNull(),
  doctor: jsonb('doctor').notNull().default({}),
  ready: boolean('ready').notNull().default(false),
  slots: jsonb('slots').notNull().default({}),
  heartbeatAt: ts('heartbeat_at').notNull().defaultNow(),
  version: text('version').notNull().default(''),
});

/** TBL-WEB-27: gộp theo group_key trong 5 phút (PSC-WEB-11). */
export const notifications = pgTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    kind: text('kind').notNull(),
    gameId: text('game_id'),
    payload: jsonb('payload').notNull().default({}),
    count: integer('count').notNull().default(1),
    readAt: ts('read_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    groupKey: text('group_key').notNull(),
  },
  (t) => [index('notif_user').on(t.userId, t.createdAt)],
);

/** TBL-WEB-29. */
export const storageUsage = pgTable('storage_usage', {
  gameId: text('game_id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  bytes: bigint('bytes', { mode: 'number' }).notNull().default(0),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/** TBL-WEB-30 (DTO-WEB-11). */
export const perfSamples = pgTable(
  'perf_samples',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id').notNull(),
    buildId: text('build_id').notNull(),
    sample: jsonb('sample').notNull(),
    at: ts('at').notNull().defaultNow(),
  },
  (t) => [index('perf_game').on(t.gameId, t.at)],
);

/** TBL-WEB-32. */
export const announcements = pgTable('announcements', {
  id: text('id').primaryKey(),
  text: varchar('text', { length: 200 }).notNull(),
  level: text('level', { enum: ['ThongTin', 'CanhBao'] }).notNull(),
  showFrom: ts('show_from').notNull(),
  showUntil: ts('show_until').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

/** TBL-WEB-33: backup.db, backup.objects, restore.drill. */
export const opsHeartbeats = pgTable('ops_heartbeats', {
  key: text('key').primaryKey(),
  at: ts('at').notNull(),
  ok: boolean('ok').notNull(),
  note: text('note').notNull().default(''),
});

/** TBL-WEB-35. */
export const upgradeCandidates = pgTable('upgrade_candidates', {
  jobId: text('job_id').primaryKey(),
  gameId: text('game_id').notNull(),
  baseVersion: integer('base_version').notNull(),
  candidateRef: text('candidate_ref').notNull(),
  report: jsonb('report').notNull().default({}),
  status: text('status', { enum: ['cho', 'chap_nhan', 'bo'] })
    .notNull()
    .default('cho'),
  decidedBy: text('decided_by'),
  decidedAt: ts('decided_at'),
});

/** TBL-WEB-36: chỉ là đệm (xoá hàng = tính lại). Worker ghi plan (nút, cache, bước cũ) sau mỗi job (CR-14). */
export const gameStatusCache = pgTable('game_status_cache', {
  gameId: text('game_id').primaryKey(),
  dataVersion: integer('data_version').notNull(),
  key: text('key').notNull().default(''),
  stage: text('stage').notNull().default('TaoMoi'),
  flags: jsonb('flags').notNull().default({}),
  report: jsonb('report').notNull().default({}),
  computedAt: ts('computed_at').notNull().defaultNow(),
});

/** Kết quả `engine status --json` (zones, nodes, cache, stale) do worker ghi sau mỗi job build/upgrade (CR-14). */
export const gamePlans = pgTable('game_plans', {
  gameId: text('game_id').primaryKey(),
  dataVersion: integer('data_version').notNull(),
  dataHash: text('data_hash').notNull(),
  plan: jsonb('plan').notNull(),
  at: ts('at').notNull().defaultNow(),
});
