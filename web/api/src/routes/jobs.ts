// Route job, sự kiện SSE, thông báo (EP-WEB-16…19, 38; FR-WEB-14, 40, 50; IF-WEB-02, PSC-WEB-15). T-0074.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { and, desc, eq, isNull } from 'drizzle-orm';

import { AppError, can, type GameAction, type NotificationView } from '@gamestudio/web-shared';

import { notifications } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import { authorizeGame } from '../http/guards.js';
import type { GameRow, SessionUser } from '../http/types.js';
import { lastEventId, readEvents } from '../services/events.js';
import {
  cancelJob,
  createJob,
  getJob,
  jobReportsOf,
  listGameJobs,
  parseCreate,
  toView,
} from '../services/jobs.js';
import { dryRunStale } from '../services/status.js';

const HEARTBEAT_MS = 20_000;
const POLL_MS = 1000;

export function jobRoutes(app: FastifyInstance, d: AppDeps): void {
  const me = (req: FastifyRequest) => req.user as SessionUser;
  const G = { gameParam: 'id' } as const;

  const jobFor = async (req: FastifyRequest, action: GameAction) => {
    const j = await getJob(d.db, (req.params as { id: string }).id);
    if (!j) throw new AppError('ERR-GEN-404');
    await authorizeGame(d, me(req), j.gameId, action);
    return j;
  };

  app.post('/api/games/:id/jobs', { config: { action: 'job.create', ...G } }, async (req, reply) => {
    const r = parseCreate(req.body);
    const g = req.game as GameRow;
    if ((r.stale || r.dryRun) && !can(me(req).role, req.perm ?? null, 'game.build_stale', g.status))
      throw new AppError('ERR-WEB-04');
    if (r.dryRun) return reply.code(200).send(await dryRunStale(d, g.id, r.tier));
    const params = {
      ...(r.zone ? { zone: r.zone } : {}),
      ...(r.tier ? { tier: r.tier } : {}),
      ...(r.stale ? { stale: true } : {}),
      ...(r.skipBake ? { skipBake: true } : {}),
    };
    const out = await createJob(d, me(req), g, r.type, { params });
    return reply.code(202).send({ ...out.job, ...(out.warning ? { warning: out.warning } : {}) });
  });

  app.get('/api/games/:id/jobs', { config: { action: 'game.view', ...G } }, async (req) =>
    listGameJobs(d.db, (req.game as GameRow).id),
  );

  app.get('/api/jobs/:id', { config: { action: 'authenticated' } }, async (req) =>
    toView(await jobFor(req, 'game.view')),
  );
  app.get('/api/jobs/:id/reports', { config: { action: 'authenticated' } }, async (req) =>
    jobReportsOf(d.db, (await jobFor(req, 'game.view')).id),
  );
  app.post('/api/jobs/:id/cancel', { config: { action: 'authenticated' } }, async (req, reply) => {
    const j = await jobFor(req, 'job.cancel');
    return reply.code(202).send(await cancelJob(d, j, me(req).id));
  });
  app.get('/api/jobs/:id/events', { config: { action: 'authenticated' } }, async (req, reply) => {
    const j = await jobFor(req, 'game.view');
    return sse(req, reply, [`job:${j.id}`]);
  });

  // IF-WEB-02: SSE theo game (game:<id>) + kênh riêng của người dùng (user:<id>).
  app.get('/api/events', { config: { action: 'authenticated' } }, async (req, reply) => {
    const q = req.query as { game?: string };
    const ch = [`user:${me(req).id}`];
    if (q.game) {
      await authorizeGame(d, me(req), q.game, 'game.view');
      ch.push(`game:${q.game}`);
    }
    return sse(req, reply, ch);
  });

  /** SSE; ?poll=1 trả JSON các sự kiện sau Last-Event-ID (dự phòng khi proxy chặn luồng, và để test). */
  async function sse(req: FastifyRequest, reply: FastifyReply, channels: string[]) {
    const q = req.query as { poll?: string; after?: string };
    const hdr = req.headers['last-event-id'];
    const fromHdr = Number(Array.isArray(hdr) ? hdr[0] : (hdr ?? q.after));
    let after = Number.isFinite(fromHdr) && fromHdr > 0 ? fromHdr : await lastEventId(d.db);
    if (q.poll === '1') {
      const ev = await readEvents(d.db, channels, Number(q.after ?? 0));
      return { events: ev, last: ev.at(-1)?.id ?? Number(q.after ?? 0) };
    }
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write(`retry: 3000\n\n`);
    let closed = false;
    let beat = Date.now();
    req.raw.on('close', () => {
      closed = true;
    });
    while (!closed) {
      const ev = await readEvents(d.db, channels, after).catch(() => []);
      for (const e of ev) {
        res.write(`id: ${e.id}\nevent: ${e.type}\ndata: ${JSON.stringify({ channel: e.channel, ...(e.payload as object) })}\n\n`);
        after = e.id;
      }
      if (Date.now() - beat > HEARTBEAT_MS) {
        res.write(': ping\n\n');
        beat = Date.now();
      }
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
    res.end();
    return reply;
  }

  // FR-WEB-50: chuông thông báo.
  app.get('/api/notifications', { config: { action: 'authenticated' } }, async (req) => {
    const rows = await d.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, me(req).id))
      .orderBy(desc(notifications.createdAt))
      .limit(50);
    return {
      unread: rows.filter((r) => !r.readAt).length,
      items: rows.map(
        (r): NotificationView => ({
          id: r.id,
          kind: r.kind,
          gameId: r.gameId,
          payload: r.payload as Record<string, unknown>,
          count: r.count,
          read: r.readAt !== null,
          createdAt: r.createdAt.toISOString(),
        }),
      ),
    };
  });
  app.post('/api/notifications/read', { config: { action: 'authenticated' } }, async (req, reply) => {
    const b = (req.body ?? {}) as { ids?: unknown };
    const ids = Array.isArray(b.ids) ? b.ids.filter((x): x is string => typeof x === 'string').slice(0, 200) : null;
    const now = new Date(d.now());
    if (ids === null)
      await d.db
        .update(notifications)
        .set({ readAt: now })
        .where(and(eq(notifications.userId, me(req).id), isNull(notifications.readAt)));
    else
      for (const id of ids)
        await d.db
          .update(notifications)
          .set({ readAt: now })
          .where(and(eq(notifications.userId, me(req).id), eq(notifications.id, id)));
    return reply.code(204).send();
  });
}
