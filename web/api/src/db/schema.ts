// Lược đồ CSDL phần W1, bảng W2 ở schema-w2.ts (MOD-WEB-18; DDD-08 §4.2 TBL-WEB-01…05, 07, 09, 10, 12, 19, 21, 23, 24, 26; CR-13 relay_calls).
// Lệch có chủ đích (CR-13 mục 4): email lưu chữ thường + unique thay citext; tsv dùng 'simple' không unaccent (PGlite
// trong test không có extension); usage_records thêm service 'claude-code' (tự báo từ cầu nối, chi phí của người dùng).
import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });
const ts = (n: string) => timestamp(n, { withTimezone: true, mode: 'date' });

export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull().unique(),
    name: text('name').notNull().default(''),
    role: text('role', { enum: ['admin', 'creator', 'viewer'] }).notNull(),
    status: text('status', { enum: ['HoatDong', 'BiKhoa'] })
      .notNull()
      .default('HoatDong'),
    createdAt: ts('created_at').notNull().defaultNow(),
    lastLoginAt: ts('last_login_at'),
  },
  (t) => [
    check('users_role', sql`${t.role} in ('admin','creator','viewer')`),
    check('users_status', sql`${t.status} in ('HoatDong','BiKhoa')`),
  ],
);

export const invitations = pgTable(
  'invitations',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    role: text('role', { enum: ['admin', 'creator', 'viewer'] }).notNull(),
    quotaInit: jsonb('quota_init'),
    invitedBy: text('invited_by').references(() => users.id),
    status: text('status', { enum: ['ChuaDung', 'DaDung', 'DaHuy'] })
      .notNull()
      .default('ChuaDung'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('invitations_open_email')
      .on(t.email)
      .where(sql`status = 'ChuaDung'`),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    idHash: bytea('id_hash').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: ts('created_at').notNull().defaultNow(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
    ip: text('ip'),
    ua: text('ua'),
    revokedAt: ts('revoked_at'),
  },
  (t) => [index('sessions_user').on(t.userId)],
);

export const quotas = pgTable('quotas', {
  userId: text('user_id').primaryKey(),
  /** W2 (CR-13 §3, CR-14): hạn mức USD/ngày chỉ cho dịch vụ ai-gateway (Gemini, ElevenLabs); Claude tự trả. */
  aiUsdPerDay: numeric('ai_usd_per_day').notNull().default('5'),
  concurrentJobs: integer('concurrent_jobs').notNull().default(2),
  storageGb: integer('storage_gb').notNull().default(20),
  maxGames: integer('max_games').notNull().default(20),
  updatedBy: text('updated_by'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const games = pgTable(
  'games',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id),
    status: text('status', { enum: ['DangLam', 'LuuTru', 'DaXoa'] })
      .notNull()
      .default('DangLam'),
    deletedAt: ts('deleted_at'),
    currentVersion: integer('current_version').notNull().default(1),
    features: jsonb('features').notNull().default({}),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('games_owner_status').on(t.ownerId, t.status),
    check('games_status', sql`${t.status} in ('DangLam','LuuTru','DaXoa')`),
  ],
);

export const gameMembers = pgTable(
  'game_members',
  {
    gameId: text('game_id')
      .notNull()
      .references(() => games.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    perm: text('perm', { enum: ['chu', 'sua', 'xem'] }).notNull(),
    addedBy: text('added_by'),
    addedAt: ts('added_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.gameId, t.userId] }),
    uniqueIndex('game_members_one_owner')
      .on(t.gameId)
      .where(sql`perm = 'chu'`),
    index('game_members_user').on(t.userId),
    check('game_members_perm', sql`${t.perm} in ('chu','sua','xem')`),
  ],
);

/** TBL-WEB-06 + TBL-WEB-05 rút gọn (W1: chỉ bản đầy đủ; nén zstd, kho đối tượng ở W2). */
export const gameVersions = pgTable(
  'game_versions',
  {
    gameId: text('game_id')
      .notNull()
      .references(() => games.id),
    n: integer('n').notNull(),
    authorId: text('author_id'),
    at: ts('at').notNull().defaultNow(),
    source: text('source', { enum: ['chat', 'editor', 'json', 'restore', 'import', 'upgrade'] }).notNull(),
    summary: text('summary').notNull().default(''),
    dataHash: text('data_hash').notNull(),
    /** W2 (PSC-WEB-07, CR-14): chỉ có khi kind='full' (mỗi 20 mốc hoặc patch dồn > 256 KB); kind='patch' giữ ops. */
    data: jsonb('data'),
    kind: text('kind', { enum: ['full', 'patch'] })
      .notNull()
      .default('full'),
    patch: jsonb('patch'),
    patchBytes: integer('patch_bytes').notNull().default(0),
    prevN: integer('prev_n'),
    name: text('name'),
    starred: boolean('starred').notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.gameId, t.n] })],
);

export const intakeSessions = pgTable('intake_sessions', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.id),
  gameId: text('game_id'),
  status: text('status').notNull(),
  /** Đầu vào gốc + các lượt trả lời để phát lại (giống thư mục phiên của CLI). */
  input: jsonb('input').notNull(),
  rounds: jsonb('rounds').notNull().default([]),
  state: jsonb('state'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/** CR-13: kết quả từ cầu nối theo (phạm vi, n). scope = 'intake:<sid>' hoặc 'chat:<msgId>'. */
export const relayCalls = pgTable(
  'relay_calls',
  {
    scope: text('scope').notNull(),
    n: integer('n').notNull(),
    ownerId: text('owner_id').notNull(),
    request: jsonb('request').notNull(),
    response: jsonb('response'),
    /** W3 (T-0083): ngữ cảnh phía máy chủ không gửi cho mô hình (vd baseVersion của đề xuất). */
    meta: jsonb('meta'),
    createdAt: ts('created_at').notNull().defaultNow(),
    answeredAt: ts('answered_at'),
  },
  (t) => [primaryKey({ columns: [t.scope, t.n] })],
);

export const briefVersions = pgTable(
  'brief_versions',
  {
    gameId: text('game_id').notNull(),
    n: integer('n').notNull(),
    brief: jsonb('brief').notNull(),
    briefMd: text('brief_md').notNull(),
    status: text('status', { enum: ['ChoXacNhan', 'DaXacNhan', 'ThayThe'] }).notNull(),
    confirmedBy: text('confirmed_by'),
    confirmedAt: ts('confirmed_at'),
  },
  (t) => [primaryKey({ columns: [t.gameId, t.n] })],
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id'),
    intakeId: text('intake_id'),
    authorId: text('author_id'),
    kind: text('kind', { enum: ['user', 'ai', 'proposal', 'job', 'system'] }).notNull(),
    body: text('body').notNull(),
    refId: text('ref_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
    tsv: tsvector('tsv').generatedAlwaysAs(sql`to_tsvector('simple', lower(body))`),
  },
  (t) => [
    index('chat_game_id').on(t.gameId, t.id),
    index('chat_intake_id').on(t.intakeId, t.id),
    index('chat_tsv').using('gin', t.tsv),
  ],
);

export const usageRecords = pgTable(
  'usage_records',
  {
    id: text('id').primaryKey(),
    at: ts('at').notNull().defaultNow(),
    day: date('day').notNull(),
    userId: text('user_id'),
    gameId: text('game_id'),
    task: text('task').notNull(),
    service: text('service', { enum: ['claude-code', 'gemini', 'elevenlabs'] }).notNull(),
    model: text('model').notNull(),
    inTokens: integer('in_tokens').notNull().default(0),
    outTokens: integer('out_tokens').notNull().default(0),
    cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
    cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
    units: numeric('units'),
    costUsd: numeric('cost_usd', { precision: 12, scale: 6 }).notNull().default('0'),
    /** true: chi phí do người dùng tự trả qua tài khoản Claude của họ (ADR-035), không tính hạn mức máy chủ. */
    selfPaid: boolean('self_paid').notNull().default(false),
  },
  (t) => [index('usage_user_day').on(t.userId, t.day), index('usage_day_task').on(t.day, t.task)],
);

export const rateBuckets = pgTable('rate_buckets', {
  key: text('key').primaryKey(),
  tokens: real('tokens').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/** TBL-WEB-24 sau CR-13: chỉ dịch vụ của ai-gateway (Gemini, ElevenLabs); không có cột khoá. */
export const aiConfig = pgTable('ai_config', {
  task: text('task').primaryKey(),
  provider: text('provider', { enum: ['gemini', 'elevenlabs'] }).notNull(),
  model: text('model').notNull(),
  priceUnit: numeric('price_unit'),
  rpm: integer('rpm').notNull().default(10),
  enabled: boolean('enabled').notNull().default(true),
  updatedBy: text('updated_by'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const auditLog = pgTable(
  'audit_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    at: ts('at').notNull().defaultNow(),
    userId: text('user_id'),
    action: text('action').notNull(),
    objectType: text('object_type').notNull(),
    objectId: text('object_id').notNull(),
    before: jsonb('before'),
    after: jsonb('after'),
    ip: text('ip'),
    requestId: text('request_id'),
  },
  (t) => [index('audit_at').on(t.at), index('audit_object').on(t.objectType, t.objectId)],
);

export * from './schema-w2.js';
export * from './schema-w3.js';
export * from './schema-w4.js';
