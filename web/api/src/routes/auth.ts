// EP-WEB-01…03 (MOD-WEB-10; FR-WEB-02, AC-08-01; SEQ-WEB-01, PSC-WEB-01). Trạng thái OIDC giữ ở máy chủ 10 phút,
// cookie gs_oidc chỉ chứa id ngẫu nhiên. Đăng nhập thử /api/auth/dev chỉ có khi profile studio-test chạy ở localhost.
import { randomBytes } from 'node:crypto';

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { AppError, type Me } from '@gamestudio/web-shared';
import { eq, count, and } from 'drizzle-orm';

import { gameMembers, quotas, users } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import { COOKIE } from '../http/guards.js';
import type { OidcState } from '../oidc.js';
import { createSession, revokeSession, SESSION_TTL_MS } from '../services/sessions.js';
import { loginWith } from '../services/users.js';

const OIDC_COOKIE = 'gs_oidc';
const OIDC_TTL_MS = 10 * 60_000;

export function authRoutes(app: FastifyInstance, d: AppDeps): void {
  const pending = new Map<string, { st: OidcState; at: number }>();
  const cookieOpts = (maxAgeS: number) => ({
    httpOnly: true,
    secure: d.config.cookieSecure,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: maxAgeS,
  });
  const ctx = (req: FastifyRequest) => ({ ip: req.ip, requestId: req.id });

  async function finish(
    req: FastifyRequest,
    reply: FastifyReply,
    claims: { email: string; emailVerified: boolean; name: string },
  ) {
    const r = await loginWith(d, claims, ctx(req));
    if (!r.ok) return { ok: false as const, code: r.code };
    const raw = await createSession(d, r.userId, req.ip, req.headers['user-agent'] ?? '');
    reply.setCookie(COOKIE, raw, cookieOpts(SESSION_TTL_MS / 1000));
    return { ok: true as const };
  }

  app.get('/api/auth/google/start', { config: { action: 'public' } }, async (_req, reply) => {
    if (!d.oidc) throw new AppError('ERR-GEN-404');
    const { url, st } = await d.oidc.start(`${d.config.publicOrigin}/api/auth/google/callback`);
    const id = randomBytes(18).toString('base64url');
    const now = d.now();
    for (const [k, v] of pending) if (now - v.at > OIDC_TTL_MS) pending.delete(k);
    pending.set(id, { st, at: now });
    reply.setCookie(OIDC_COOKIE, id, cookieOpts(OIDC_TTL_MS / 1000));
    return reply.redirect(url, 302);
  });

  app.get('/api/auth/google/callback', { config: { action: 'public' } }, async (req, reply) => {
    if (!d.oidc) throw new AppError('ERR-GEN-404');
    const id = req.cookies[OIDC_COOKIE] ?? '';
    const p = pending.get(id);
    pending.delete(id);
    reply.clearCookie(OIDC_COOKIE, { path: '/' });
    if (!p || d.now() - p.at > OIDC_TTL_MS) return reply.redirect('/login?err=ERR-WEB-03', 302);
    let claims;
    try {
      claims = await d.oidc.callback(new URL(req.url, d.config.publicOrigin), p.st);
    } catch (e) {
      d.log.error({ err: (e as Error).message, requestId: req.id }, 'oidc callback');
      return reply.redirect('/login?err=ERR-WEB-01', 302);
    }
    const r = await finish(req, reply, claims);
    return reply.redirect(r.ok ? '/' : `/login?err=${r.code}`, 302);
  });

  app.post('/api/auth/dev', { config: { action: 'public' } }, async (req, reply) => {
    if (!d.config.devLogin) throw new AppError('ERR-GEN-404');
    const b = (req.body ?? {}) as { email?: unknown; name?: unknown };
    if (typeof b.email !== 'string') throw new AppError('ERR-GEN-400', { chiTiet: 'email' });
    const r = await finish(req, reply, {
      email: b.email,
      emailVerified: true,
      name: typeof b.name === 'string' ? b.name : '',
    });
    if (!r.ok) throw new AppError(r.code);
    return reply.code(204).send();
  });

  app.post('/api/auth/logout', { config: { action: 'authenticated' } }, async (req, reply) => {
    if (req.user) await revokeSession(d, req.user.sessionHash);
    reply.clearCookie(COOKIE, { path: '/' });
    return reply.code(204).send();
  });

  app.get('/api/me', { config: { action: 'authenticated' } }, async (req): Promise<Me> => {
    const u = req.user as NonNullable<typeof req.user>;
    const q = (await d.db.select().from(quotas).where(eq(quotas.userId, u.id)))[0];
    const [n] = await d.db
      .select({ n: count() })
      .from(gameMembers)
      .where(and(eq(gameMembers.userId, u.id), eq(gameMembers.perm, 'chu')));
    const row = (await d.db.select().from(users).where(eq(users.id, u.id)))[0];
    return {
      id: u.id,
      email: u.email,
      name: row?.name ?? u.name,
      role: row?.role ?? u.role,
      quota: {
        concurrentJobs: q?.concurrentJobs ?? 2,
        storageGb: q?.storageGb ?? 20,
        maxGames: q?.maxGames ?? 20,
        games: n?.n ?? 0,
      },
    };
  });
}
