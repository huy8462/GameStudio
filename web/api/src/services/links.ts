// Link chơi thử và kiểm duyệt (PSC-WEB-09 createLink/play, PSC-WEB-18, PSC-WEB-21 resolveLink/retarget; FR-WEB-36, 38,
// 55, 65; AC-08-06; EP-WEB-30, 31, 49, 55). Token 128 bit, chỉ lưu sha256, hiện một lần. T-0090.
import { createHash, randomBytes } from 'node:crypto';

import { and, desc, eq, isNull, sql } from 'drizzle-orm';

import {
  AppError,
  LINK_TTL_DAYS,
  linkActive,
  linkExpiry,
  type LinkMode,
  type LinkTtl,
  type LinkView,
} from '@gamestudio/web-shared';

import { games, publications, shareLinks } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { SessionUser } from '../http/types.js';
import { audit } from './audit.js';
import { emit, notify } from './events.js';

type LinkRow = typeof shareLinks.$inferSelect;
type PubRow = typeof publications.$inferSelect;
type Ctx = { ip: string; requestId: string };

export const hashToken = (t: string): string => createHash('sha256').update(t).digest('hex');
const iso = (x: Date | null) => x?.toISOString() ?? null;

function view(l: LinkRow, n: number): LinkView {
  return {
    id: l.id,
    publicationId: l.publicationId,
    publicationN: n,
    mode: l.mode,
    tokenHint: l.tokenHint,
    expiresAt: iso(l.expiresAt),
    requireLogin: l.requireLogin,
    createdAt: l.createdAt.toISOString(),
    revokedAt: iso(l.revokedAt),
    lastUsedAt: iso(l.lastUsedAt),
  };
}

/** Bản xuất bản dùng được cho link: chưa gỡ và đã xác nhận (bản "chưa đạt" cần xác nhận). */
function usable(p: PubRow | undefined | null): p is PubRow {
  return !!p && p.takenDownAt === null && p.confirmedAt !== null;
}

export async function createLink(
  d: AppDeps,
  u: SessionUser,
  p: PubRow,
  body: { ttlDays?: unknown; requireLogin?: unknown; mode?: unknown },
  ctx: Ctx,
): Promise<LinkView> {
  if (!usable(p)) throw new AppError('ERR-GEN-400', { chiTiet: 'bản xuất bản đã gỡ hoặc chưa xác nhận' });
  const ttl = (body.ttlDays === undefined ? 7 : body.ttlDays) as LinkTtl;
  if (!(LINK_TTL_DAYS as readonly unknown[]).includes(ttl))
    throw new AppError('ERR-GEN-400', { chiTiet: 'ttlDays 1, 7, 30 hoặc null' }, '/ttlDays');
  const mode: LinkMode = body.mode === 'moiNhat' ? 'moiNhat' : 'coDinh';
  const token = randomBytes(16).toString('base64url');
  const exp = linkExpiry(d.now(), ttl);
  const [row] = await d.db
    .insert(shareLinks)
    .values({
      id: d.newId(),
      gameId: p.gameId,
      publicationId: p.id,
      tokenHash: hashToken(token),
      tokenHint: token.slice(-4),
      mode,
      expiresAt: exp === null ? null : new Date(exp),
      requireLogin: body.requireLogin === true,
      createdBy: u.id,
      createdAt: new Date(d.now()),
    })
    .returning();
  const l = row as LinkRow;
  await audit(d, {
    userId: u.id,
    action: 'link_create',
    objectType: 'link',
    objectId: l.id,
    after: { ttl, mode },
    ...ctx,
  });
  return { ...view(l, p.n), url: `${d.config.publicOrigin}/p/${token}` };
}

export async function listLinks(d: AppDeps, gameId: string, publicationId?: string): Promise<LinkView[]> {
  const rows = await d.db
    .select({ l: shareLinks, n: publications.n })
    .from(shareLinks)
    .innerJoin(publications, eq(publications.id, shareLinks.publicationId))
    .where(
      publicationId
        ? and(eq(shareLinks.gameId, gameId), eq(shareLinks.publicationId, publicationId))
        : eq(shareLinks.gameId, gameId),
    )
    .orderBy(desc(shareLinks.createdAt));
  return rows.map((r) => view(r.l, r.n));
}

export async function getLink(d: AppDeps, id: string): Promise<LinkRow | null> {
  return (await d.db.select().from(shareLinks).where(eq(shareLinks.id, id)).limit(1))[0] ?? null;
}

export async function revokeLink(d: AppDeps, u: SessionUser, l: LinkRow, ctx: Ctx, reason?: string): Promise<void> {
  if (l.revokedAt) return;
  await d.db
    .update(shareLinks)
    .set({ revokedAt: new Date(d.now()), revokedBy: u.id, revokeReason: reason ?? null })
    .where(eq(shareLinks.id, l.id));
  await audit(d, {
    userId: u.id,
    action: reason ? 'link_revoke_admin' : 'link_revoke',
    objectType: 'link',
    objectId: l.id,
    ...(reason ? { after: { reason } } : {}),
    ...ctx,
  });
}

/** PSC-WEB-21 resolveLink: null → 410 SCR-WEB-14. */
export async function resolveLink(d: AppDeps, token: string): Promise<{ link: LinkRow; pub: PubRow } | null> {
  if (!/^[A-Za-z0-9_-]{22}$/.test(token)) return null;
  const l = (
    await d.db
      .select()
      .from(shareLinks)
      .where(eq(shareLinks.tokenHash, hashToken(token)))
      .limit(1)
  )[0];
  if (!l) return null;
  const now = d.now();
  if (!linkActive({ revokedAt: l.revokedAt?.getTime() ?? null, expiresAt: l.expiresAt?.getTime() ?? null }, now))
    return null;
  const pub =
    l.mode === 'coDinh'
      ? (await d.db.select().from(publications).where(eq(publications.id, l.publicationId)).limit(1))[0]
      : (
          await d.db
            .select()
            .from(publications)
            .where(
              and(eq(publications.gameId, l.gameId), isNull(publications.takenDownAt), eq(publications.notMet, false)),
            )
            .orderBy(desc(publications.n))
            .limit(1)
        )[0];
  if (!usable(pub)) return null;
  if (!l.lastUsedAt || now - l.lastUsedAt.getTime() > 60_000)
    await d.db
      .update(shareLinks)
      .set({ lastUsedAt: new Date(now) })
      .where(eq(shareLinks.id, l.id));
  return { link: l, pub };
}

/** EP-WEB-55: đổi chế độ một link hoặc chuyển mọi link cố định của game sang bản mới. */
export async function retarget(
  d: AppDeps,
  u: SessionUser,
  gameId: string,
  publicationId: string,
  ctx: Ctx,
  link?: { id: string; mode?: LinkMode },
): Promise<{ updated: number }> {
  const p = (await d.db.select().from(publications).where(eq(publications.id, publicationId)).limit(1))[0];
  if (!p || p.gameId !== gameId || !usable(p))
    throw new AppError('ERR-GEN-400', { chiTiet: 'bản xuất bản không dùng được' });
  const where = link
    ? and(eq(shareLinks.id, link.id), eq(shareLinks.gameId, gameId))
    : and(eq(shareLinks.gameId, gameId), eq(shareLinks.mode, 'coDinh'), isNull(shareLinks.revokedAt));
  const before = await d.db.select().from(shareLinks).where(where);
  await d.db
    .update(shareLinks)
    .set({ publicationId, ...(link?.mode ? { mode: link.mode } : {}) })
    .where(where);
  for (const b of before)
    await audit(d, {
      userId: u.id,
      action: 'link.retarget',
      objectType: 'link',
      objectId: b.id,
      before: { publicationId: b.publicationId, mode: b.mode },
      after: { publicationId, mode: link?.mode ?? b.mode },
      ...ctx,
    });
  return { updated: before.length };
}

/** PSC-WEB-18 takedown: gỡ bản + thu hồi mọi link trỏ tới bản đó; báo chủ game (MSG-WEB-05). */
export async function takedown(d: AppDeps, admin: SessionUser, p: PubRow, reason: string, ctx: Ctx): Promise<void> {
  if (reason.trim().length < 10) throw new AppError('ERR-GEN-400', { chiTiet: 'lý do ≥ 10 ký tự' }, '/reason');
  const now = new Date(d.now());
  await d.db
    .update(publications)
    .set({ takenDownAt: now, takenDownBy: admin.id, takedownReason: reason })
    .where(eq(publications.id, p.id));
  await d.db
    .update(shareLinks)
    .set({ revokedAt: now, revokedBy: admin.id, revokeReason: reason })
    .where(and(eq(shareLinks.publicationId, p.id), isNull(shareLinks.revokedAt)));
  await d.objects.remove(`public/play/${p.publicId}`);
  await notifyOwner(d, p.gameId, { what: 'publication', n: p.n, reason });
  await audit(d, {
    userId: admin.id,
    action: 'publication_takedown',
    objectType: 'publication',
    objectId: p.id,
    after: { reason },
    ...ctx,
  });
  await emit(d.db, `game:${p.gameId}`, 'publication.changed', { id: p.id });
}

export async function notifyOwner(d: AppDeps, gameId: string, payload: Record<string, unknown>): Promise<void> {
  const g = (await d.db.select({ ownerId: games.ownerId }).from(games).where(eq(games.id, gameId)))[0];
  if (g) await notify(d, { userId: g.ownerId, kind: 'moderation', gameId, payload, groupKey: `moderation:${gameId}` });
}

/** EP-WEB-49 danh sách link cho quản trị (lọc còn mở / không cần đăng nhập). */
export async function adminLinks(d: AppDeps, q: { open?: boolean; requireLogin?: boolean }) {
  const cond = [];
  if (q.open) cond.push(isNull(shareLinks.revokedAt));
  if (q.requireLogin !== undefined) cond.push(eq(shareLinks.requireLogin, q.requireLogin));
  const rows = await d.db
    .select({ l: shareLinks, n: publications.n, gameName: games.name })
    .from(shareLinks)
    .innerJoin(publications, eq(publications.id, shareLinks.publicationId))
    .innerJoin(games, eq(games.id, shareLinks.gameId))
    .where(cond.length ? and(...cond) : sql`true`)
    .orderBy(desc(shareLinks.createdAt))
    .limit(200);
  return rows.map((r) => ({ ...view(r.l, r.n), gameId: r.l.gameId, gameName: r.gameName }));
}
