// Thư viện game và dữ liệu (FR-WEB-08, FR-WEB-09; EP-WEB-09, 13, 14, 28; PSC-WEB-04 rút gọn, PSC-WEB-10; STM-WEB-03).
// W2 (T-0076): ghi/đọc qua versions.ts (game_heads + mốc full/patch); khoá sửa ở W3.
import { and, desc, eq, inArray, lt, ne, sql } from 'drizzle-orm';

import { applyPatch, type Json, type JsonPatchOp } from '@gamestudio/schema';
import { AppError, type GamePerm, type GameSummary } from '@gamestudio/web-shared';

import type { Db } from '../db/client.js';
import { gameMembers, games, gameStatusCache } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { GameRow, SessionUser } from '../http/types.js';
import { audit } from './audit.js';
import type { Ctx } from './users.js';
import { checkGameQuota } from './quota.js';
import { readHead, readVersion, writeVersion } from './versions.js';

export const TRASH_DAYS = 30;
export type LibraryFilter = 'mine' | 'shared' | 'archived' | 'trash' | 'unfinished';

export async function loadGame(
  db: Db,
  id: string,
  userId: string,
): Promise<{ game: GameRow; perm: GamePerm | null } | null> {
  const g = (await db.select().from(games).where(eq(games.id, id)).limit(1))[0];
  if (!g) return null;
  const m = (
    await db
      .select({ perm: gameMembers.perm })
      .from(gameMembers)
      .where(and(eq(gameMembers.gameId, id), eq(gameMembers.userId, userId)))
  )[0];
  return { game: g, perm: m?.perm ?? null };
}

/** Danh sách luôn JOIN game_members của người gọi (cách ly dữ liệu, PSC-WEB-02). */
export async function listGames(
  d: AppDeps,
  u: SessionUser,
  filter: LibraryFilter,
  before?: string,
  limit = 50,
): Promise<{ items: GameSummary[]; next?: string }> {
  const cond = [eq(gameMembers.userId, u.id)];
  if (filter === 'mine') cond.push(eq(gameMembers.perm, 'chu'), eq(games.status, 'DangLam'));
  if (filter === 'shared') cond.push(ne(gameMembers.perm, 'chu'), eq(games.status, 'DangLam'));
  if (filter === 'archived') cond.push(eq(games.status, 'LuuTru'));
  if (filter === 'trash') cond.push(eq(gameMembers.perm, 'chu'), eq(games.status, 'DaXoa'));
  // FR-WEB-60 "Đang dở": chưa DaXuatBan hoặc có thay đổi chưa xuất bản (đọc đệm, không tính lại từng thẻ).
  if (filter === 'unfinished')
    cond.push(
      eq(games.status, 'DangLam'),
      sql`(${gameStatusCache.stage} is null or ${gameStatusCache.stage} <> 'DaXuatBan' or coalesce((${gameStatusCache.flags}->>'thayDoiChuaXuatBan')::int, 0) > 0)`,
    );
  if (before) cond.push(lt(games.updatedAt, new Date(before)));
  const rows = await d.db
    .select({ g: games, perm: gameMembers.perm, stage: gameStatusCache.stage, flags: gameStatusCache.flags })
    .from(games)
    .innerJoin(gameMembers, eq(gameMembers.gameId, games.id))
    .leftJoin(gameStatusCache, eq(gameStatusCache.gameId, games.id))
    .where(and(...cond))
    .orderBy(desc(games.updatedAt))
    .limit(limit + 1);
  const items = rows.slice(0, limit).map((r): GameSummary => ({
    id: r.g.id,
    name: r.g.name,
    status: r.g.status,
    ownerId: r.g.ownerId,
    myPerm: r.perm,
    currentVersion: r.g.currentVersion,
    updatedAt: r.g.updatedAt.toISOString(),
    stage: r.stage ?? null,
    pending: pendingOf(r.flags),
  }));
  const last = items.at(-1);
  return rows.length > limit && last ? { items, next: last.updatedAt } : { items };
}

/** Số việc còn treo trên thẻ game (FR-WEB-60): tổng các cờ đếm của báo cáo tiến độ. */
function pendingOf(flags: unknown): number {
  if (!flags || typeof flags !== 'object') return 0;
  const f = flags as Record<string, unknown>;
  return (
    ['deXuatChoDuyet', 'assetChoDuyet', 'jobLoi', 'thieuProvenance']
      .map((k) => (typeof f[k] === 'number' ? (f[k] as number) : 0))
      .reduce((a, b) => a + b, 0) + (f['canNangCap'] === true ? 1 : 0)
  );
}

/** Id game chưa dùng: slug, slug-2, … */
export async function freeGameId(db: Db, slug: string): Promise<string> {
  const like = await db
    .select({ id: games.id })
    .from(games)
    .where(sql`${games.id} = ${slug} or ${games.id} like ${`${slug}-%`}`);
  const taken = new Set(like.map((r) => r.id));
  if (!taken.has(slug)) return slug;
  for (let i = 2; ; i++) if (!taken.has(`${slug}-${i}`)) return `${slug}-${i}`;
}

export async function createGame(
  tx: Db,
  d: AppDeps,
  owner: string,
  g: { id: string; name: string; data: Record<string, unknown>; source: 'chat' | 'import'; summary: string },
): Promise<void> {
  const now = new Date(d.now());
  await tx
    .insert(games)
    .values({ id: g.id, name: g.name.slice(0, 80), ownerId: owner, createdAt: now, updatedAt: now });
  await tx.insert(gameMembers).values({ gameId: g.id, userId: owner, perm: 'chu', addedBy: owner, addedAt: now });
  await writeVersion(tx, {
    gameId: g.id,
    authorId: owner,
    at: now,
    source: g.source,
    summary: g.summary,
    data: g.data,
    patch: null,
  });
}

export async function patchGame(
  d: AppDeps,
  u: SessionUser,
  g: GameRow,
  p: { name?: string; status?: 'DangLam' | 'LuuTru' },
  ctx: Ctx,
): Promise<void> {
  if (p.name !== undefined && (p.name.trim() === '' || p.name.length > 80))
    throw new AppError('ERR-GEN-400', { chiTiet: 'tên 1–80 ký tự' }, '/name');
  const next = { ...(p.name ? { name: p.name.trim() } : {}), ...(p.status ? { status: p.status } : {}) };
  await d.db
    .update(games)
    .set({ ...next, updatedAt: new Date(d.now()) })
    .where(eq(games.id, g.id));
  if (p.status && p.status !== g.status)
    await audit(d, {
      userId: u.id,
      action: 'game_archive',
      objectType: 'game',
      objectId: g.id,
      before: { status: g.status },
      after: next,
      ...ctx,
    });
}

/** Xoá mềm vào thùng rác 30 ngày (FR-WEB-09); khôi phục về DangLam. Xoá vĩnh viễn là job purge (W2). */
export async function trashGame(
  d: AppDeps,
  u: SessionUser,
  g: GameRow,
  ctx: Ctx,
): Promise<{ deletedAt: string; purgeAt: string }> {
  const at = d.now();
  await d.db
    .update(games)
    .set({ status: 'DaXoa', deletedAt: new Date(at), updatedAt: new Date(at) })
    .where(eq(games.id, g.id));
  await audit(d, { userId: u.id, action: 'game_delete', objectType: 'game', objectId: g.id, ...ctx });
  return { deletedAt: new Date(at).toISOString(), purgeAt: new Date(at + TRASH_DAYS * 86400_000).toISOString() };
}

export async function restoreGame(d: AppDeps, u: SessionUser, g: GameRow, ctx: Ctx): Promise<void> {
  if (g.status !== 'DaXoa') throw new AppError('ERR-GEN-400', { chiTiet: 'game không ở thùng rác' });
  await d.db
    .update(games)
    .set({ status: 'DangLam', deletedAt: null, updatedAt: new Date(d.now()) })
    .where(eq(games.id, g.id));
  await audit(d, { userId: u.id, action: 'game_restore', objectType: 'game', objectId: g.id, ...ctx });
}

export async function readData(
  d: AppDeps,
  gameId: string,
  n?: number,
): Promise<{ version: number; dataHash: string; data: Record<string, unknown> }> {
  return readVersion(d.db, gameId, n);
}

/** Nhân bản: sao dữ liệu bản mới nhất sang game mới do người gọi làm chủ (FR-WEB-08). */
export async function duplicateGame(d: AppDeps, u: SessionUser, g: GameRow, ctx: Ctx): Promise<string> {
  await checkGameQuota(d, u.id);
  const head = await readData(d, g.id);
  const id = await freeGameId(d.db, `${g.id}-ban-sao`);
  await d.db.transaction(async (tx) => {
    await createGame(tx as never, d, u.id, {
      id,
      name: `${g.name} (bản sao)`,
      data: head.data,
      source: 'import',
      summary: `Nhân bản từ ${g.id} v${head.version}`,
    });
  });
  await audit(d, {
    userId: u.id,
    action: 'game_duplicate',
    objectType: 'game',
    objectId: id,
    after: { from: g.id },
    ...ctx,
  });
  return id;
}

/** EP-WEB-14 (rút gọn): baseVersion cũ → 409 ERR-WEB-07; sai schema → 422 ERR-WEB-08. */
export async function patchData(
  d: AppDeps,
  u: SessionUser,
  g: GameRow,
  req: { baseVersion: number; patch: JsonPatchOp[]; summary?: string; source?: 'editor' | 'json' | 'chat' },
): Promise<{ version: number; dataHash: string }> {
  if (!Array.isArray(req.patch) || req.patch.length === 0 || req.patch.length > 2000)
    throw new AppError('ERR-GEN-400', { chiTiet: 'patch 1–2.000 op' }, '/patch');
  return d.db.transaction(async (txr) => {
    const tx = txr as unknown as Db;
    const head = await readHead(tx, g.id);
    if (head.version !== req.baseVersion) throw new AppError('ERR-WEB-07', { latestVersion: head.version });
    const r = applyPatch(head.data as Json, req.patch, { validate: true });
    if (!r.ok) {
      const e = r.error;
      const first = e.code === 'schema' ? Object.entries(e.errors)[0] : undefined;
      const field = first
        ? `${first[0]}${first[1][0]?.instancePath ?? ''}`
        : `op ${e.code === 'patch' ? e.opIndex : 0}`;
      throw new AppError('ERR-WEB-08', { truong: field }, field);
    }
    return writeVersion(tx, {
      gameId: g.id,
      authorId: u.id,
      at: new Date(d.now()),
      source: req.source ?? 'editor',
      summary: req.summary ?? '',
      data: r.value.doc as Record<string, unknown>,
      patch: req.patch,
    });
  });
}

/** EP-WEB-28: chủ đặt quyền sua/xem/null (thu hồi) cho người dùng khác; không đổi quyền chủ. */
export async function setMembers(
  d: AppDeps,
  u: SessionUser,
  g: GameRow,
  members: { userId: string; perm: 'sua' | 'xem' | null }[],
  ctx: Ctx,
): Promise<{ userId: string; perm: GamePerm }[]> {
  if (members.some((m) => m.userId === g.ownerId))
    throw new AppError('ERR-GEN-400', { chiTiet: 'không đổi quyền chủ game' });
  await d.db.transaction(async (tx) => {
    for (const m of members) {
      await tx.delete(gameMembers).where(and(eq(gameMembers.gameId, g.id), eq(gameMembers.userId, m.userId)));
      if (m.perm)
        await tx
          .insert(gameMembers)
          .values({ gameId: g.id, userId: m.userId, perm: m.perm, addedBy: u.id, addedAt: new Date(d.now()) });
    }
  });
  await audit(d, { userId: u.id, action: 'member_change', objectType: 'game', objectId: g.id, after: members, ...ctx });
  const ids = members.map((m) => m.userId);
  return ids.length === 0
    ? []
    : await d.db
        .select({ userId: gameMembers.userId, perm: gameMembers.perm })
        .from(gameMembers)
        .where(and(eq(gameMembers.gameId, g.id), inArray(gameMembers.userId, ids)));
}
