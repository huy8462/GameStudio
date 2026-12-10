// Lược đồ CSDL phần W4 (MOD-WEB-18; DDD-08 §4.2 TBL-WEB-17 publications, TBL-WEB-18 share_links; DDD-03 TBL-AST-03
// asset_usages rút gọn; EP-WEB-27 uploads; PSC-WEB-22 import_checks). T-0089…T-0093; CR-16. Migration 0003_w4.
import { boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

const ts = (n: string) => timestamp(n, { withTimezone: true, mode: 'date' });

/** TBL-WEB-17: mỗi lần xuất bản một hàng bất biến (QT-WEB-10); gỡ = taken_down_at. */
export const publications = pgTable(
  'publications',
  {
    id: text('id').primaryKey(),
    /** ULID dùng trong URL /play/<publicId>/. */
    publicId: text('public_id').notNull().unique(),
    gameId: text('game_id').notNull(),
    n: integer('n').notNull(),
    jobId: text('job_id').notNull(),
    dataVersion: integer('data_version').notNull(),
    publishJson: jsonb('publish_json').notNull().default({}),
    notMet: boolean('not_met').notNull().default(false),
    /** {result, reasons[]} của QA nhẹ chạy trong job publish (FR-WEB-37). */
    qa: jsonb('qa').notNull().default({}),
    /** Bản "chưa đạt" cần chủ game xác nhận (EP-WEB-29 confirm); bản đạt xác nhận ngay. */
    confirmedAt: ts('confirmed_at'),
    credits: jsonb('credits').notNull().default({}),
    changes: jsonb('changes').notNull().default([]),
    changesMore: integer('changes_more').notNull().default(0),
    previousId: text('previous_id'),
    createdBy: text('created_by').notNull(),
    createdAt: ts('created_at').notNull(),
    takenDownAt: ts('taken_down_at'),
    takenDownBy: text('taken_down_by'),
    takedownReason: text('takedown_reason'),
  },
  (t) => [uniqueIndex('publications_game_n').on(t.gameId, t.n)],
);

/** TBL-WEB-18: token 128 bit chỉ lưu sha256 (PSC-WEB-09). */
export const shareLinks = pgTable(
  'share_links',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id').notNull(),
    publicationId: text('publication_id').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    tokenHint: text('token_hint').notNull(),
    mode: text('mode', { enum: ['coDinh', 'moiNhat'] })
      .notNull()
      .default('coDinh'),
    expiresAt: ts('expires_at'),
    requireLogin: boolean('require_login').notNull().default(false),
    createdBy: text('created_by').notNull(),
    createdAt: ts('created_at').notNull(),
    revokedAt: ts('revoked_at'),
    revokedBy: text('revoked_by'),
    revokeReason: text('revoke_reason'),
    lastUsedAt: ts('last_used_at'),
  },
  (t) => [index('share_links_game_mode').on(t.gameId, t.mode)],
);

/** DDD-03 TBL-AST-03 rút gọn: game dùng asset của game khác bằng tham chiếu assetId@version (FR-AST-37). */
export const assetUsages = pgTable(
  'asset_usages',
  {
    gameId: text('game_id').notNull(),
    assetId: text('asset_id').notNull(),
    version: integer('version').notNull(),
    ownerGameId: text('owner_game_id').notNull(),
    addedBy: text('added_by').notNull(),
    usedAt: ts('used_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.gameId, t.assetId, t.version] }),
    index('asset_usages_owner').on(t.ownerGameId, t.assetId, t.version),
  ],
);

/** EP-WEB-27: tải lên theo phần (8 MB/phần, ≤ 2 GB) vào private/tmp/uploads/<id>/. */
export const uploads = pgTable('uploads', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  parts: integer('parts').notNull().default(0),
  bytes: integer('bytes').notNull().default(0),
  status: text('status', { enum: ['DangTai', 'Xong'] })
    .notNull()
    .default('DangTai'),
  createdAt: ts('created_at').notNull(),
});

/** PSC-WEB-22: kết quả kiểm gói, token dùng một lần trong 24 giờ. */
export const importChecks = pgTable('import_checks', {
  tokenHash: text('token_hash').primaryKey(),
  uploadId: text('upload_id').notNull(),
  uploadedBy: text('uploaded_by').notNull(),
  report: jsonb('report').notNull(),
  gameId: text('game_id'),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
});
