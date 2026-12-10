// Khoá sửa (MOD-WEB-17 locks.ts; FR-WEB-24, AC-08-04; PSC-WEB-06, STM-WEB-02, SEQ-WEB-05). T-0082.
// Một phiên giữ khoá mỗi game; nhịp 60 s, hết hạn khi nhịp > 180 s hoặc 15 phút không thao tác; chủ game cướp khoá,
// phiên cũ được ân hạn 10 s để gửi nốt thay đổi (thành mốc). Lệch CR-15: PATCH dữ liệu tự xin khoá khi trống.
import { eq } from 'drizzle-orm';

import { AppError } from '@gamestudio/web-shared';

import type { Db } from '../db/client.js';
import { editLocks, users } from '../db/schema.js';
import type { SessionUser } from '../http/types.js';
import { emit } from './events.js';

export const HEARTBEAT_S = 60;
export const STALE_HEARTBEAT_S = 180;
export const IDLE_S = 15 * 60;
export const GRACE_S = 10;

export interface LockView {
  held: boolean;
  mine: boolean;
  holder?: { userId: string; name: string };
  acquiredAt?: string;
  heartbeatS: number;
}

type Row = typeof editLocks.$inferSelect;

export const lockAlive = (r: Row, now: number): boolean =>
  now - r.heartbeatAt.getTime() <= STALE_HEARTBEAT_S * 1000 && now - r.lastActivityAt.getTime() <= IDLE_S * 1000;

const graceOk = (r: Row, s: string, now: number): boolean =>
  r.graceSessionHash === s && r.graceUntil !== null && now <= r.graceUntil.getTime();

async function row(db: Db, gameId: string): Promise<Row | undefined> {
  return (await db.select().from(editLocks).where(eq(editLocks.gameId, gameId)))[0];
}

async function holderName(db: Db, userId: string): Promise<string> {
  const u = (await db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, userId)))[0];
  return u?.name || u?.email || 'người khác';
}

export async function lockView(db: Db, gameId: string, u: SessionUser, now: number): Promise<LockView> {
  const r = await row(db, gameId);
  if (!r || !lockAlive(r, now)) return { held: false, mine: false, heartbeatS: HEARTBEAT_S };
  return {
    held: true,
    mine: r.sessionHash === u.sessionHash,
    holder: { userId: r.userId, name: await holderName(db, r.userId) },
    acquiredAt: r.acquiredAt.toISOString(),
    heartbeatS: HEARTBEAT_S,
  };
}

/** acquire: trống/hết hạn/của mình → giữ; người khác giữ → 423 ERR-WEB-06 {ten}. */
export async function acquire(db: Db, gameId: string, u: SessionUser, now: number): Promise<LockView> {
  const at = new Date(now);
  const r = await row(db, gameId);
  if (r && lockAlive(r, now) && r.sessionHash !== u.sessionHash)
    throw new AppError('ERR-WEB-06', { ten: await holderName(db, r.userId) });
  const set = { userId: u.id, sessionHash: u.sessionHash, heartbeatAt: at, lastActivityAt: at };
  if (!r) await db.insert(editLocks).values({ gameId, acquiredAt: at, ...set });
  else
    await db
      .update(editLocks)
      .set(r.sessionHash === u.sessionHash ? set : { ...set, acquiredAt: at, graceSessionHash: null, graceUntil: null })
      .where(eq(editLocks.gameId, gameId));
  if (!r || r.sessionHash !== u.sessionHash) await emit(db, `game:${gameId}`, 'lock.changed', { userId: u.id });
  return lockView(db, gameId, u, now);
}

export async function heartbeat(db: Db, gameId: string, u: SessionUser, now: number): Promise<LockView> {
  const r = await row(db, gameId);
  if (!r || r.sessionHash !== u.sessionHash || !lockAlive(r, now)) return acquire(db, gameId, u, now);
  await db
    .update(editLocks)
    .set({ heartbeatAt: new Date(now) })
    .where(eq(editLocks.gameId, gameId));
  return lockView(db, gameId, u, now);
}

export async function release(db: Db, gameId: string, u: SessionUser): Promise<void> {
  const r = await row(db, gameId);
  if (!r || r.sessionHash !== u.sessionHash) return;
  await db.delete(editLocks).where(eq(editLocks.gameId, gameId));
  await emit(db, `game:${gameId}`, 'lock.changed', { userId: null });
}

/** SEQ-WEB-05: chủ game cướp khoá; phiên cũ ân hạn GRACE_S giây. */
export async function takeover(db: Db, gameId: string, u: SessionUser, now: number): Promise<{ from: string | null }> {
  const r = await row(db, gameId);
  const at = new Date(now);
  const prev = r && lockAlive(r, now) && r.sessionHash !== u.sessionHash ? r : undefined;
  const set = {
    userId: u.id,
    sessionHash: u.sessionHash,
    acquiredAt: at,
    heartbeatAt: at,
    lastActivityAt: at,
    graceSessionHash: prev?.sessionHash ?? null,
    graceUntil: prev ? new Date(now + GRACE_S * 1000) : null,
  };
  if (!r) await db.insert(editLocks).values({ gameId, ...set });
  else await db.update(editLocks).set(set).where(eq(editLocks.gameId, gameId));
  await emit(db, `game:${gameId}`, 'lock.changed', { userId: u.id, takeoverFrom: prev?.userId ?? null });
  return { from: prev?.userId ?? null };
}

/** PSC-WEB-04 bước đầu: ghi dữ liệu cần giữ khoá (hoặc ân hạn); trống/hết hạn → tự xin (CR-15). Đặt last_activity. */
export async function assertWriter(db: Db, gameId: string, u: SessionUser, now: number): Promise<void> {
  const r = await row(db, gameId);
  if (r && graceOk(r, u.sessionHash, now)) return;
  if (!r || r.sessionHash !== u.sessionHash || !lockAlive(r, now)) await acquire(db, gameId, u, now);
  await db
    .update(editLocks)
    .set({ lastActivityAt: new Date(now) })
    .where(eq(editLocks.gameId, gameId));
}
