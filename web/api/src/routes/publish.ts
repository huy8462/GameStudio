// Route xuất bản, link chơi thử, trang chơi, kiểm duyệt (EP-WEB-29, 30, 31, 48, 49, 55; FR-WEB-36…39, 55, 59, 64, 65;
// SCR-WEB-14; AC-08-06). /play/<publicId>/* phục vụ bản bất biến từ public/play (thay Caddy forward_auth, như CR-14). T-0089…T-0091.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';

import { AppError, type LinkMode } from '@gamestudio/web-shared';

import { publications } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import { authorizeGame } from '../http/guards.js';
import type { GameRow, SessionUser } from '../http/types.js';
import {
  adminLinks,
  createLink,
  getLink,
  listLinks,
  notifyOwner,
  resolveLink,
  retarget,
  revokeLink,
  takedown,
} from '../services/links.js';
import {
  confirmPublication,
  getPublication,
  listPublications,
  publishPreview,
  pubView,
  requestPublish,
} from '../services/publish.js';
import { transferOwner } from '../services/sharing.js';
import { sendObject } from './preview.js';

const PUB_ID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** SCR-WEB-14: trang "Link không còn hiệu lực" (410, ERR-WEB-09). */
function gone(reply: FastifyReply): FastifyReply {
  return reply
    .code(410)
    .header('content-type', 'text/html; charset=utf-8')
    .send(
      '<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
        '<title>Link không còn hiệu lực</title></head><body style="font-family:sans-serif;text-align:center;padding:3rem">' +
        '<h1>Link không còn hiệu lực.</h1><p>Link đã hết hạn hoặc đã bị thu hồi. Hãy xin chủ game một link mới.</p></body></html>',
    );
}

export function publishRoutes(app: FastifyInstance, d: AppDeps): void {
  const me = (req: FastifyRequest) => req.user as SessionUser;
  const game = (req: FastifyRequest) => req.game as GameRow;
  const ctx = (req: FastifyRequest) => ({ ip: req.ip, requestId: req.id });
  const G = { gameParam: 'id' } as const;
  const pubFor = async (req: FastifyRequest, action: 'game.view' | 'game.publish' | 'link.manage') => {
    const p = await getPublication(d.db, (req.params as { id: string }).id);
    if (!p) throw new AppError('ERR-GEN-404');
    await authorizeGame(d, me(req), p.gameId, action);
    return p;
  };

  app.get('/api/games/:id/publish/preview', { config: { action: 'game.publish', ...G } }, async (req) =>
    publishPreview(d, game(req)),
  );
  app.post('/api/games/:id/publish', { config: { action: 'game.publish', ...G } }, async (req, reply) =>
    reply.code(202).send(await requestPublish(d, me(req), game(req), (req.body ?? {}) as object, ctx(req))),
  );
  app.get('/api/games/:id/publications', { config: { action: 'game.view', ...G } }, async (req) => ({
    items: await listPublications(d.db, game(req).id),
  }));
  app.post('/api/publications/:id/confirm', { config: { action: 'authenticated' } }, async (req) =>
    confirmPublication(d, me(req), await pubFor(req, 'game.publish'), ctx(req)),
  );
  app.get('/api/publications/:id/links', { config: { action: 'authenticated' } }, async (req) => {
    const p = await pubFor(req, 'link.manage');
    return { items: await listLinks(d, p.gameId, p.id) };
  });
  app.post('/api/publications/:id/links', { config: { action: 'authenticated' } }, async (req, reply) =>
    reply
      .code(201)
      .send(await createLink(d, me(req), await pubFor(req, 'link.manage'), (req.body ?? {}) as object, ctx(req))),
  );
  app.get('/api/games/:id/links', { config: { action: 'link.manage', ...G } }, async (req) => ({
    items: await listLinks(d, game(req).id),
  }));
  const linkFor = async (req: FastifyRequest, action: 'link.manage' | 'link.retarget') => {
    const l = await getLink(d, (req.params as { id: string }).id);
    if (!l) throw new AppError('ERR-GEN-404');
    await authorizeGame(d, me(req), l.gameId, action);
    return l;
  };
  app.delete('/api/links/:id', { config: { action: 'authenticated' } }, async (req) => {
    await revokeLink(d, me(req), await linkFor(req, 'link.manage'), ctx(req));
    return { ok: true };
  });
  app.patch('/api/links/:id', { config: { action: 'authenticated' } }, async (req) => {
    const l = await linkFor(req, 'link.retarget');
    const b = (req.body ?? {}) as { mode?: unknown; publicationId?: unknown };
    const mode: LinkMode | undefined = b.mode === 'moiNhat' || b.mode === 'coDinh' ? b.mode : undefined;
    const pid = typeof b.publicationId === 'string' ? b.publicationId : l.publicationId;
    return retarget(d, me(req), l.gameId, pid, ctx(req), { id: l.id, ...(mode ? { mode } : {}) });
  });
  app.post('/api/games/:id/links/retarget', { config: { action: 'link.retarget', ...G } }, async (req) => {
    const b = (req.body ?? {}) as { publicationId?: unknown };
    if (typeof b.publicationId !== 'string') throw new AppError('ERR-GEN-400', { chiTiet: 'publicationId' });
    return retarget(d, me(req), game(req).id, b.publicationId, ctx(req));
  });

  // EP-WEB-31: link chơi thử → player Unity cùng engineVersion của bản xuất bản.
  app.get('/p/:token', { config: { action: 'public' } }, async (req, reply) => {
    const token = (req.params as { token: string }).token;
    const r = await resolveLink(d, token);
    if (!r) return gone(reply);
    if (r.link.requireLogin && !req.user)
      return reply.redirect(`/?next=${encodeURIComponent(`/p/${token}`)}#/login`, 302);
    const pj = r.pub.publishJson as { engineVersion?: unknown };
    const ver =
      typeof pj.engineVersion === 'string' && /^\d+\.\d+\.\d+$/.test(pj.engineVersion)
        ? pj.engineVersion
        : (d.config.engineVersion ?? '0.1.0');
    const q = new URLSearchParams({
      manifest: `/play/${r.pub.publicId}/manifest.json`,
      mode: 'play',
      credits: `/play/${r.pub.publicId}/credits.json`,
    });
    return reply.redirect(`/engine/${ver}/index.html?${q.toString()}`, 302);
  });
  // Tệp gói tĩnh: nhóm 'read' (600/IP) vì player tải nhiều tệp một lần; /p/ giữ 'public' 30/phút.
  app.get('/play/:pid/*', { config: { action: 'public', rate: 'read' } }, async (req, reply) => {
    const p = req.params as { pid: string; '*': string };
    // Chỉ dữ liệu gói (không HTML/JS/SVG cùng nguồn: chặn XSS lưu trữ qua bản xuất bản; NFR-WEB-09).
    if (!PUB_ID.test(p.pid) || /\.(html?|m?js|css|svg|xml)(\.(br|gz))?$/i.test(p['*']))
      throw new AppError('ERR-GEN-404');
    const pub = (await d.db.select().from(publications).where(eq(publications.publicId, p.pid)).limit(1))[0];
    if (!pub || pub.takenDownAt) return gone(reply);
    return sendObject(d, reply, `public/play/${p.pid}`, p['*']);
  });

  // Quản trị (PSC-WEB-18; FR-WEB-55, 59).
  app.get('/api/admin/links', { config: { action: 'admin.moderation' } }, async (req) => {
    const q = req.query as { open?: string; requireLogin?: string };
    return {
      items: await adminLinks(d, {
        ...(q.open === '1' ? { open: true } : {}),
        ...(q.requireLogin === '1' ? { requireLogin: true } : q.requireLogin === '0' ? { requireLogin: false } : {}),
      }),
    };
  });
  app.delete('/api/admin/links/:id', { config: { action: 'admin.moderation' } }, async (req) => {
    const l = await getLink(d, (req.params as { id: string }).id);
    if (!l) throw new AppError('ERR-GEN-404');
    const reason = String((req.body as { reason?: unknown } | undefined)?.reason ?? '').trim();
    if (reason.length < 10) throw new AppError('ERR-GEN-400', { chiTiet: 'lý do ≥ 10 ký tự' }, '/reason');
    await revokeLink(d, me(req), l, ctx(req), reason);
    await notifyOwner(d, l.gameId, { what: 'link', hint: l.tokenHint, reason });
    return { ok: true };
  });
  app.post('/api/admin/publications/:id/takedown', { config: { action: 'admin.moderation' } }, async (req) => {
    const p = await getPublication(d.db, (req.params as { id: string }).id);
    if (!p) throw new AppError('ERR-GEN-404');
    await takedown(d, me(req), p, String((req.body as { reason?: unknown } | undefined)?.reason ?? ''), ctx(req));
    return pubView({ ...p, takenDownAt: new Date(d.now()) });
  });
  app.post('/api/admin/games/:id/transfer', { config: { action: 'admin.moderation' } }, async (req) =>
    transferOwner(d, me(req), (req.params as { id: string }).id, (req.body ?? {}) as object, ctx(req)),
  );
}
