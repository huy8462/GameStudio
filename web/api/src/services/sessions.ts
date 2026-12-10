// Phiên đăng nhập (MOD-WEB-06, PSC-WEB-01, TBL-WEB-03; FR-WEB-02, FR-WEB-03, FR-WEB-46).
// Cookie gs_sid = base64url(32 byte); CSDL chỉ giữ SHA-256. Hạn 7 ngày, nhàn rỗi 12 giờ. Bộ đệm 30 s nên khoá tài
// khoản có hiệu lực ≤ 30 s ở tiến trình khác; tiến trình hiện tại xoá đệm ngay (W1 chạy một tiến trình api).
import { createHash, randomBytes } from 'node:crypto';

import { and, eq, isNull } from 'drizzle-orm';

import { sessions, users } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { SessionUser } from '../http/types.js';

export const SESSION_TTL_MS = 7 * 24 * 3600_000;
export const IDLE_MS = 12 * 3600_000;
const CACHE_MS = 30_000;
const TOUCH_MS = 60_000;

interface Cached {
  user: SessionUser;
  lastSeenAt: number;
  expiresAt: number;
  at: number;
}
const cache = new Map<string, Cached>();

export const hashToken = (raw: string): Buffer => createHash('sha256').update(raw).digest();

export async function createSession(d: AppDeps, userId: string, ip: string, ua: string): Promise<string> {
  const raw = randomBytes(32).toString('base64url');
  const now = new Date(d.now());
  await d.db.insert(sessions).values({
    idHash: hashToken(raw),
    userId,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: new Date(d.now() + SESSION_TTL_MS),
    ip,
    ua: ua.slice(0, 300),
  });
  return raw;
}

export async function authenticate(d: AppDeps, raw: string | undefined): Promise<SessionUser | null> {
  if (!raw || raw.length > 100) return null;
  const h = hashToken(raw);
  const key = h.toString('hex');
  const now = d.now();
  let c = cache.get(key);
  if (!c || now - c.at > CACHE_MS) {
    const rows = await d.db
      .select({ s: sessions, u: users })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.idHash, h), isNull(sessions.revokedAt)))
      .limit(1);
    const r = rows[0];
    if (!r || r.u.status !== 'HoatDong') {
      cache.delete(key);
      return null;
    }
    c = {
      user: { id: r.u.id, email: r.u.email, name: r.u.name, role: r.u.role, sessionHash: key },
      lastSeenAt: r.s.lastSeenAt.getTime(),
      expiresAt: r.s.expiresAt.getTime(),
      at: now,
    };
    cache.set(key, c);
  }
  if (now > c.expiresAt || now - c.lastSeenAt > IDLE_MS) return null;
  if (now - c.lastSeenAt > TOUCH_MS) {
    c.lastSeenAt = now;
    await d.db
      .update(sessions)
      .set({ lastSeenAt: new Date(now) })
      .where(eq(sessions.idHash, h));
  }
  return c.user;
}

export async function revokeSession(d: AppDeps, keyHex: string): Promise<void> {
  cache.delete(keyHex);
  await d.db
    .update(sessions)
    .set({ revokedAt: new Date(d.now()) })
    .where(eq(sessions.idHash, Buffer.from(keyHex, 'hex')));
}

/** Khoá tài khoản: thu hồi mọi phiên (FR-WEB-03), xoá đệm của người dùng. */
export async function revokeUser(d: AppDeps, userId: string): Promise<void> {
  for (const [k, v] of cache) if (v.user.id === userId) cache.delete(k);
  await d.db
    .update(sessions)
    .set({ revokedAt: new Date(d.now()) })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}

/** Đổi vai trò: xoá đệm để quyền mới áp ngay. */
export function forgetUser(userId: string): void {
  for (const [k, v] of cache) if (v.user.id === userId) cache.delete(k);
}
