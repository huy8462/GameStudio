// Chia sẻ game và chuyển chủ (FR-WEB-35, 59; EP-WEB-28 bổ sung danh sách + tìm người theo email; EP-WEB-48 transfer;
// PSC-WEB-18). Đổi/thu hồi quyền có hiệu lực ngay vì quyền kiểm ở mỗi yêu cầu (PSC-WEB-02). T-0091.
import { and, eq } from 'drizzle-orm';

import { AppError } from '@gamestudio/web-shared';

import { gameMembers, games, users } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { GameRow, SessionUser } from '../http/types.js';
import { audit } from './audit.js';
import { emit, notify } from './events.js';

type Ctx = { ip: string; requestId: string };

export async function listMembers(d: AppDeps, gameId: string) {
  return d.db
    .select({ userId: gameMembers.userId, perm: gameMembers.perm, name: users.name, email: users.email })
    .from(gameMembers)
    .innerJoin(users, eq(users.id, gameMembers.userId))
    .where(eq(gameMembers.gameId, gameId))
    .orderBy(gameMembers.perm, users.name);
}

/** Tìm người dùng hoạt động theo email đúng (không liệt kê, không đoán: chỉ khớp tuyệt đối). */
export async function lookupUser(d: AppDeps, email: string): Promise<{ id: string; name: string } | null> {
  const e = email.trim().toLowerCase();
  if (!/^[^@\s]{1,64}@[^@\s]{1,190}$/.test(e)) throw new AppError('ERR-GEN-400', { chiTiet: 'email' }, '/email');
  const u = (
    await d.db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.email, e), eq(users.status, 'HoatDong')))
      .limit(1)
  )[0];
  return u ?? null;
}

/** Báo người được chia sẻ (FR-WEB-35; kind shared). */
export async function notifyShared(
  d: AppDeps,
  g: GameRow,
  members: { userId: string; perm: 'sua' | 'xem' | null }[],
): Promise<void> {
  for (const m of members)
    if (m.perm)
      await notify(d, {
        userId: m.userId,
        kind: 'shared',
        gameId: g.id,
        payload: { gameName: g.name, perm: m.perm },
        groupKey: `shared:${g.id}`,
      });
}

/** EP-WEB-48 / PSC-WEB-18 transfer: chủ mới HoatDong, vai creator/admin; chủ cũ thành sua hoặc bị gỡ. */
export async function transferOwner(
  d: AppDeps,
  admin: SessionUser,
  gameId: string,
  body: { newOwnerId?: unknown; oldOwnerPerm?: unknown; reason?: unknown },
  ctx: Ctx,
): Promise<{ ownerId: string }> {
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 10) throw new AppError('ERR-GEN-400', { chiTiet: 'lý do ≥ 10 ký tự' }, '/reason');
  const g = (await d.db.select().from(games).where(eq(games.id, gameId)).limit(1))[0];
  if (!g || g.status === 'DaXoa') throw new AppError('ERR-GEN-404');
  const nid = typeof body.newOwnerId === 'string' ? body.newOwnerId : '';
  const nu = (await d.db.select().from(users).where(eq(users.id, nid)).limit(1))[0];
  if (!nu || nu.status !== 'HoatDong' || (nu.role !== 'creator' && nu.role !== 'admin'))
    throw new AppError(
      'ERR-GEN-400',
      { chiTiet: 'chủ mới phải hoạt động, vai Người tạo game hoặc Quản trị' },
      '/newOwnerId',
    );
  if (nu.id === g.ownerId) return { ownerId: g.ownerId };
  const keepOld = body.oldOwnerPerm === 'sua';
  await d.db.transaction(async (tx) => {
    await tx.delete(gameMembers).where(and(eq(gameMembers.gameId, gameId), eq(gameMembers.userId, nu.id)));
    await tx.delete(gameMembers).where(and(eq(gameMembers.gameId, gameId), eq(gameMembers.perm, 'chu')));
    await tx
      .insert(gameMembers)
      .values({ gameId, userId: nu.id, perm: 'chu', addedBy: admin.id, addedAt: new Date(d.now()) });
    if (keepOld)
      await tx
        .insert(gameMembers)
        .values({ gameId, userId: g.ownerId, perm: 'sua', addedBy: admin.id, addedAt: new Date(d.now()) });
    await tx
      .update(games)
      .set({ ownerId: nu.id, updatedAt: new Date(d.now()) })
      .where(eq(games.id, gameId));
  });
  for (const uid of [g.ownerId, nu.id])
    await notify(d, {
      userId: uid,
      kind: 'owner_transfer',
      gameId,
      payload: { gameName: g.name, newOwner: nu.name || nu.email, reason },
      groupKey: `owner:${gameId}`,
    });
  await audit(d, {
    userId: admin.id,
    action: 'owner_transfer',
    objectType: 'game',
    objectId: gameId,
    before: { ownerId: g.ownerId },
    after: { ownerId: nu.id, oldOwnerPerm: keepOld ? 'sua' : null, reason },
    ...ctx,
  });
  await emit(d.db, `game:${gameId}`, 'members.changed', {});
  return { ownerId: nu.id };
}
