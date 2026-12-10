// Thư viện game, dữ liệu, thành viên, chat, tiếp nhận (MOD-WEB-11, 12, 15; EP-WEB-04…06, 09…11, 13, 14, 28, 56, 57, 58).
import type { FastifyInstance, FastifyRequest } from 'fastify';

import type { JsonPatchOp } from '@gamestudio/schema';
import { AppError, type RelayResult } from '@gamestudio/web-shared';

import type { AppDeps } from '../deps.js';
import type { GameRow, SessionUser } from '../http/types.js';
import { listChat, postChat, relayChat } from '../services/chat.js';
import {
  duplicateGame,
  listGames,
  patchData,
  patchGame,
  readData,
  restoreGame,
  setMembers,
  trashGame,
  type LibraryFilter,
} from '../services/games.js';
import { notifyShared } from '../services/sharing.js';
import {
  answerIntake,
  confirmIntake,
  getIntake,
  listOpenIntakes,
  relayIntake,
  startIntake,
} from '../services/intake.js';

const FILTERS: readonly LibraryFilter[] = ['mine', 'shared', 'archived', 'trash', 'unfinished'];

export function gameRoutes(app: FastifyInstance, d: AppDeps): void {
  const ctx = (req: FastifyRequest) => ({ ip: req.ip, requestId: req.id });
  const me = (req: FastifyRequest) => req.user as SessionUser;
  const game = (req: FastifyRequest) => req.game as GameRow;
  const G = { gameParam: 'id' } as const;

  app.get('/api/games', { config: { action: 'authenticated' } }, async (req) => {
    const q = req.query as { filter?: string; before?: string };
    const f = FILTERS.find((x) => x === q.filter) ?? 'mine';
    return listGames(d, me(req), f, q.before);
  });
  app.get('/api/games/:id', { config: { action: 'game.view', ...G } }, async (req) => ({
    ...game(req),
    myPerm: req.perm,
  }));
  app.patch('/api/games/:id', { config: { action: 'game.archive', ...G } }, async (req) => {
    const b = (req.body ?? {}) as { name?: unknown; status?: unknown };
    const status = b.status === 'DangLam' || b.status === 'LuuTru' ? b.status : undefined;
    await patchGame(
      d,
      me(req),
      game(req),
      { ...(typeof b.name === 'string' ? { name: b.name } : {}), ...(status ? { status } : {}) },
      ctx(req),
    );
    return { ok: true };
  });
  app.post('/api/games/:id/duplicate', { config: { action: 'game.duplicate', ...G } }, async (req, reply) =>
    reply.code(201).send({ gameId: await duplicateGame(d, me(req), game(req), ctx(req)) }),
  );
  app.delete('/api/games/:id', { config: { action: 'game.delete', ...G } }, async (req, reply) =>
    reply.code(202).send(await trashGame(d, me(req), game(req), ctx(req))),
  );
  app.post('/api/games/:id/restore', { config: { action: 'game.delete', ...G } }, async (req) => {
    await restoreGame(d, me(req), game(req), ctx(req));
    return { ok: true };
  });

  app.get('/api/games/:id/data', { config: { action: 'game.view', ...G } }, async (req, reply) => {
    const v = (req.query as { version?: string }).version;
    const r = await readData(d, game(req).id, v && /^\d+$/.test(v) ? Number(v) : undefined);
    reply.header('etag', `"${r.dataHash}"`);
    if (req.headers['if-none-match'] === `"${r.dataHash}"`) return reply.code(304).send();
    return r;
  });
  app.patch('/api/games/:id/data', { config: { action: 'game.edit', ...G } }, async (req) => {
    const b = (req.body ?? {}) as { baseVersion?: unknown; patch?: unknown; summary?: unknown; source?: unknown };
    if (typeof b.baseVersion !== 'number') throw new AppError('ERR-GEN-400', { chiTiet: 'baseVersion' });
    const source = b.source === 'json' ? 'json' : 'editor';
    return patchData(d, me(req), game(req), {
      baseVersion: b.baseVersion,
      patch: b.patch as JsonPatchOp[],
      source,
      ...(typeof b.summary === 'string' ? { summary: b.summary } : {}),
    });
  });
  app.put('/api/games/:id/members', { config: { action: 'game.share', ...G } }, async (req) => {
    const b = (req.body ?? {}) as { members?: unknown };
    if (!Array.isArray(b.members)) throw new AppError('ERR-GEN-400', { chiTiet: 'members[]' });
    const members = (b.members as { userId?: unknown; perm?: unknown }[]).map((m) => {
      if (typeof m.userId !== 'string' || !(m.perm === 'sua' || m.perm === 'xem' || m.perm === null))
        throw new AppError('ERR-GEN-400', { chiTiet: 'userId, perm' });
      return { userId: m.userId, perm: m.perm as 'sua' | 'xem' | null };
    });
    const out = await setMembers(d, me(req), game(req), members, ctx(req));
    await notifyShared(d, game(req), members); // FR-WEB-35 (W4, T-0091)
    return { members: out };
  });

  app.get('/api/games/:id/chat', { config: { action: 'game.view', ...G } }, async (req) => {
    const q = req.query as { before?: string; q?: string; limit?: string };
    return listChat(
      d,
      { gameId: game(req).id },
      {
        ...(q.before ? { before: q.before } : {}),
        ...(q.q ? { q: q.q } : {}),
        ...(q.limit ? { limit: Number(q.limit) } : {}),
      },
    );
  });
  app.post('/api/games/:id/chat', { config: { action: 'game.view', ...G } }, async (req) =>
    postChat(d, me(req), game(req), ((req.body ?? {}) as { text?: string }).text ?? ''),
  );
  app.post('/api/games/:id/chat/:msgId/relay', { config: { action: 'game.view', ...G } }, async (req) =>
    relayChat(d, me(req), game(req), (req.params as { msgId: string }).msgId, req.body as RelayResult),
  );

  const I = { bodyLimit: 80 * 1024 * 1024 };
  app.post('/api/intake', { ...I, config: { action: 'game.create' } }, async (req) =>
    startIntake(d, me(req), (req.body ?? {}) as Parameters<typeof startIntake>[2]),
  );
  app.get('/api/me/intake', { config: { action: 'authenticated' } }, async (req) => ({
    items: await listOpenIntakes(d, me(req)),
  }));
  app.get('/api/intake/:sid', { config: { action: 'authenticated' } }, async (req) =>
    getIntake(d, me(req), (req.params as { sid: string }).sid),
  );
  app.get('/api/intake/:sid/chat', { config: { action: 'authenticated' } }, async (req) => {
    await getIntake(d, me(req), (req.params as { sid: string }).sid);
    return listChat(d, { intakeId: (req.params as { sid: string }).sid }, { limit: 100 });
  });
  app.post('/api/intake/:sid/answers', { config: { action: 'game.create' } }, async (req) =>
    answerIntake(
      d,
      me(req),
      (req.params as { sid: string }).sid,
      (req.body ?? {}) as Parameters<typeof answerIntake>[3],
    ),
  );
  app.post('/api/intake/:sid/relay', { ...I, config: { action: 'game.create' } }, async (req) =>
    relayIntake(d, me(req), (req.params as { sid: string }).sid, req.body as RelayResult),
  );
  app.post('/api/intake/:sid/confirm', { config: { action: 'game.create' } }, async (req, reply) =>
    reply.code(201).send(await confirmIntake(d, me(req), (req.params as { sid: string }).sid, ctx(req))),
  );
}
