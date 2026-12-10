// Người dùng và lời mời (FR-WEB-01, 02, 03; PSC-WEB-01 đăng nhập, PSC-WEB-16 bảo vệ quản trị; STM-WEB-04; TBL-WEB-01, 02, 19).
import { and, count, desc, eq, ne } from 'drizzle-orm';

import { AppError, type InviteView, type SysRole, type UserView } from '@gamestudio/web-shared';

import { invitations, quotas, users } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { SessionUser } from '../http/types.js';
import { audit } from './audit.js';
import { forgetUser, revokeUser } from './sessions.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const normEmail = (e: string): string => e.trim().toLowerCase();

export interface Ctx {
  ip: string;
  requestId: string;
}

/** Kết quả đăng nhập: id người dùng hoặc mã lỗi (ERR-WEB-01 chưa mời / chưa xác minh, ERR-WEB-02 bị khoá). */
export async function loginWith(
  d: AppDeps,
  claims: { email: string; emailVerified: boolean; name: string },
  ctx: Ctx,
): Promise<{ ok: true; userId: string } | { ok: false; code: 'ERR-WEB-01' | 'ERR-WEB-02' }> {
  const email = normEmail(claims.email);
  const deny = async (code: 'ERR-WEB-01' | 'ERR-WEB-02') => {
    await audit(d, {
      userId: null,
      action: 'login_denied',
      objectType: 'email',
      objectId: email,
      after: { code },
      ...ctx,
    });
    return { ok: false as const, code };
  };
  if (!claims.emailVerified || !EMAIL.test(email)) return deny('ERR-WEB-01');
  const u = (await d.db.select().from(users).where(eq(users.email, email)).limit(1))[0];
  if (u?.status === 'BiKhoa') return deny('ERR-WEB-02');
  let userId = u?.id;
  if (!u) {
    const inv = (
      await d.db
        .select()
        .from(invitations)
        .where(and(eq(invitations.email, email), eq(invitations.status, 'ChuaDung')))
        .limit(1)
    )[0];
    if (!inv) return deny('ERR-WEB-01');
    userId = d.newId();
    const id = userId;
    await d.db.transaction(async (tx) => {
      await tx.insert(users).values({ id, email, name: claims.name.slice(0, 100), role: inv.role });
      const q = (inv.quotaInit ?? {}) as Partial<{ concurrentJobs: number; storageGb: number; maxGames: number }>;
      await tx.insert(quotas).values({ userId: id, ...q });
      await tx.update(invitations).set({ status: 'DaDung' }).where(eq(invitations.id, inv.id));
    });
  }
  await d.db
    .update(users)
    .set({ lastLoginAt: new Date(d.now()) })
    .where(eq(users.id, userId as string));
  await audit(d, { userId: userId as string, action: 'login', objectType: 'user', objectId: userId as string, ...ctx });
  return { ok: true, userId: userId as string };
}

/** Bảng users rỗng và có BOOTSTRAP_ADMIN_EMAIL → tạo lời mời admin (quản trị đầu tiên). */
export async function bootstrapAdmin(d: AppDeps): Promise<void> {
  const email = d.config.bootstrapAdminEmail;
  if (!email) return;
  const [n] = await d.db.select({ n: count() }).from(users);
  if ((n?.n ?? 0) > 0) return;
  const e = normEmail(email);
  const open = await d.db
    .select()
    .from(invitations)
    .where(and(eq(invitations.email, e), eq(invitations.status, 'ChuaDung')));
  if (open.length === 0) await d.db.insert(invitations).values({ id: d.newId(), email: e, role: 'admin' });
}

const inviteView = (r: typeof invitations.$inferSelect): InviteView => ({
  id: r.id,
  email: r.email,
  role: r.role,
  status: r.status,
  createdAt: r.createdAt.toISOString(),
});

export async function listInvites(d: AppDeps): Promise<InviteView[]> {
  return (await d.db.select().from(invitations).orderBy(desc(invitations.createdAt)).limit(500)).map(inviteView);
}

export async function invite(
  d: AppDeps,
  actor: SessionUser,
  body: { email: string; role: SysRole; quotaInit?: Record<string, number> },
  ctx: Ctx,
): Promise<InviteView> {
  const email = normEmail(body.email);
  if (!EMAIL.test(email)) throw new AppError('ERR-GEN-400', { chiTiet: 'email' }, '/email');
  const exists = await d.db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (exists.length > 0) throw new AppError('ERR-GEN-400', { chiTiet: 'email đã là người dùng' }, '/email');
  const open = await d.db
    .select()
    .from(invitations)
    .where(and(eq(invitations.email, email), eq(invitations.status, 'ChuaDung')));
  if (open[0]) return inviteView(open[0]);
  const row = {
    id: d.newId(),
    email,
    role: body.role,
    quotaInit: body.quotaInit ?? null,
    invitedBy: actor.id,
    createdAt: new Date(d.now()),
  };
  await d.db.insert(invitations).values(row);
  await audit(d, {
    userId: actor.id,
    action: 'invite',
    objectType: 'invitation',
    objectId: row.id,
    after: { email, role: body.role },
    ...ctx,
  });
  return inviteView({ ...row, status: 'ChuaDung' });
}

export async function cancelInvite(d: AppDeps, actor: SessionUser, id: string, ctx: Ctx): Promise<void> {
  const r = await d.db
    .update(invitations)
    .set({ status: 'DaHuy' })
    .where(and(eq(invitations.id, id), eq(invitations.status, 'ChuaDung')))
    .returning({ id: invitations.id });
  if (r.length === 0) throw new AppError('ERR-GEN-404');
  await audit(d, { userId: actor.id, action: 'invite_cancel', objectType: 'invitation', objectId: id, ...ctx });
}

const userView = (u: typeof users.$inferSelect): UserView => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  status: u.status,
  lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
});

export async function listUsers(d: AppDeps): Promise<UserView[]> {
  return (await d.db.select().from(users).orderBy(users.email).limit(1000)).map(userView);
}

/** PSC-WEB-16: không khoá/hạ chính mình, không khoá/hạ quản trị cuối cùng (ERR-WEB-13). Khoá → thu hồi mọi phiên. */
export async function patchUser(
  d: AppDeps,
  actor: SessionUser,
  id: string,
  p: { status?: 'HoatDong' | 'BiKhoa'; role?: SysRole },
  ctx: Ctx,
): Promise<UserView> {
  const demote = p.status === 'BiKhoa' || (p.role !== undefined && p.role !== 'admin');
  return d.db.transaction(async (tx) => {
    const t = (await tx.select().from(users).where(eq(users.id, id)).limit(1))[0];
    if (!t) throw new AppError('ERR-GEN-404');
    if (demote && t.id === actor.id) throw new AppError('ERR-WEB-13');
    if (demote && t.role === 'admin') {
      const [n] = await tx
        .select({ n: count() })
        .from(users)
        .where(and(eq(users.role, 'admin'), eq(users.status, 'HoatDong'), ne(users.id, id)));
      if ((n?.n ?? 0) === 0) throw new AppError('ERR-WEB-13');
    }
    const next = { ...(p.status ? { status: p.status } : {}), ...(p.role ? { role: p.role } : {}) };
    const [u] = await tx.update(users).set(next).where(eq(users.id, id)).returning();
    if (!u) throw new AppError('ERR-GEN-404');
    const before = { status: t.status, role: t.role };
    if (p.status && p.status !== t.status)
      await audit(
        { ...d, db: tx as never },
        { userId: actor.id, action: 'user_lock', objectType: 'user', objectId: id, before, after: next, ...ctx },
      );
    if (p.role && p.role !== t.role)
      await audit(
        { ...d, db: tx as never },
        { userId: actor.id, action: 'role_change', objectType: 'user', objectId: id, before, after: next, ...ctx },
      );
    if (p.status === 'BiKhoa') await revokeUser({ ...d, db: tx as never }, id);
    else forgetUser(id);
    return userView(u);
  });
}
