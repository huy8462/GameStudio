// Lược đồ CSDL phần W3 (MOD-WEB-18; DDD-08 §4.2 TBL-WEB-08 edit_locks, TBL-WEB-11 change_proposals, TBL-WEB-16/17
// assets + asset_reviews rút gọn theo game; T-0082, T-0083; CR-15). Migration 0002_w3.
import { boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';

const ts = (n: string) => timestamp(n, { withTimezone: true, mode: 'date' });

/** TBL-WEB-08 (STM-WEB-02, PSC-WEB-06): một người sửa một game; phiên ân hạn sau khi bị cướp khoá. */
export const editLocks = pgTable('edit_locks', {
  gameId: text('game_id').primaryKey(),
  userId: text('user_id').notNull(),
  sessionHash: text('session_hash').notNull(),
  acquiredAt: ts('acquired_at').notNull(),
  heartbeatAt: ts('heartbeat_at').notNull(),
  lastActivityAt: ts('last_activity_at').notNull(),
  graceSessionHash: text('grace_session_hash'),
  graceUntil: ts('grace_until'),
});

export const PROPOSAL_STATUS = ['ChoDuyet', 'DaDuyet', 'DuyetMotPhan', 'DaBo', 'HetHan'] as const;

/** TBL-WEB-11 (DTO-INT-08, STM-INT-03). */
export const changeProposals = pgTable(
  'change_proposals',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id').notNull(),
    authorId: text('author_id').notNull(),
    /** Tin chat gốc (FR-WEB-12) hoặc null khi từ editor hội thoại (FR-DLG-31). */
    msgId: text('msg_id'),
    task: text('task', { enum: ['propose', 'dialogue_draft'] }).notNull(),
    baseVersion: integer('base_version').notNull(),
    request: text('request').notNull(),
    summary: text('summary').notNull(),
    ops: jsonb('ops').notNull(),
    rejectedOps: jsonb('rejected_ops').notNull().default([]),
    impact: jsonb('impact').notNull(),
    major: boolean('major').notNull().default(false),
    briefUpdate: jsonb('brief_update'),
    status: text('status', { enum: PROPOSAL_STATUS }).notNull().default('ChoDuyet'),
    decidedBy: text('decided_by'),
    decidedAt: ts('decided_at'),
    appliedOps: jsonb('applied_ops'),
    appliedVersion: integer('applied_version'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('proposals_game').on(t.gameId, t.createdAt)],
);

/** W4 thêm NgungDung (FR-AST-38; CR-16). */
export const ASSET_STATUS = ['ChoDuyet', 'DaDuyet', 'TuChoi', 'NgungDung'] as const;

/** TBL-WEB-16 rút gọn (CR-15): asset theo game cho SCR-AST-01/02; job asset (worker) hoặc nhập ghi hàng ChoDuyet. */
export const assets = pgTable(
  'assets',
  {
    gameId: text('game_id').notNull(),
    assetId: text('asset_id').notNull(),
    version: integer('version').notNull(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    status: text('status', { enum: ASSET_STATUS }).notNull().default('ChoDuyet'),
    /** FR-AST-33: rủi ro cao cần 2 vòng duyệt. */
    risk: text('risk', { enum: ['thuong', 'cao'] })
      .notNull()
      .default('thuong'),
    round: integer('round').notNull().default(0),
    /** Thông số Pass/Warn/Fail (tri LOD0, vật liệu, texture…). */
    metrics: jsonb('metrics').notNull().default({}),
    /** {origin, license, recipe?} (FR-AST-31). */
    source: jsonb('source').notNull().default({}),
    /** Khoá kho đối tượng của ảnh turntable 0/90/180/270 + ảnh trong cảnh. */
    images: jsonb('images').notNull().default([]),
    /** Biến thể nhỏ trong safeRanges (FR-AST-35: được "Duyệt cả lưới"). */
    minorVariant: boolean('minor_variant').notNull().default(false),
    /** W4 kho chung (FR-AST-36): tag phong cách, khoá thư mục tệp trong kho, sha256 gộp, thay thế khi NgungDung. */
    tags: jsonb('tags').notNull().default([]),
    objectKey: text('object_key'),
    sha256: text('sha256'),
    replacementRef: text('replacement_ref'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.gameId, t.assetId, t.version] }), index('assets_status').on(t.gameId, t.status)],
);

/** TBL-WEB-17: lịch sử duyệt (FR-AST-34). */
export const assetReviews = pgTable(
  'asset_reviews',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id').notNull(),
    assetId: text('asset_id').notNull(),
    version: integer('version').notNull(),
    decision: text('decision', { enum: ['duyet', 'tu_choi'] }).notNull(),
    reason: text('reason'),
    byUser: text('by_user').notNull(),
    at: ts('at').notNull().defaultNow(),
  },
  (t) => [index('asset_reviews_asset').on(t.gameId, t.assetId, t.version)],
);
