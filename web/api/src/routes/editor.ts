// Route W3 (MOD-WEB-11, 12, 14; EP-WEB-12 đề xuất, EP-WEB-15 khoá sửa, EP-WEB-21…23 duyệt asset, EP-DLG-* editor thoại;
// FR-WEB-12, 15, 24, FR-AST-34, 35, FR-DLG-29, 31). T-0082, T-0083.
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { AppError, type RelayResult } from '@gamestudio/web-shared';

import type { AppDeps } from '../deps.js';
import type { GameRow, SessionUser } from '../http/types.js';
import { approveGrid, assetHistory, listAssets, reviewAsset } from '../services/assets.js';
import { audit } from '../services/audit.js';
import { checkTree, relayDraft, startDraft } from '../services/dialogue.js';
import { acquire, heartbeat, lockView, release, takeover } from '../services/locks.js';
import { approveProposal, getProposal, listProposals, rejectProposal } from '../services/proposals.js';

export function editorRoutes(app: FastifyInstance, d: AppDeps): void {
  const me = (req: FastifyRequest) => req.user as SessionUser;
  const game = (req: FastifyRequest) => req.game as GameRow;
  const p = (req: FastifyRequest) => req.params as Record<string, string>;
  const b = (req: FastifyRequest) => (req.body ?? {}) as Record<string, unknown>;
  const G = { gameParam: 'id' } as const;

  // Khoá sửa (FR-WEB-24, AC-08-04).
  app.get('/api/games/:id/lock', { config: { action: 'game.view', ...G } }, async (req) =>
    lockView(d.db, game(req).id, me(req), d.now()),
  );
  app.put('/api/games/:id/lock', { config: { action: 'game.edit', ...G } }, async (req) =>
    acquire(d.db, game(req).id, me(req), d.now()),
  );
  app.post('/api/games/:id/lock/heartbeat', { config: { action: 'game.edit', ...G } }, async (req) =>
    heartbeat(d.db, game(req).id, me(req), d.now()),
  );
  app.delete('/api/games/:id/lock', { config: { action: 'game.edit', ...G } }, async (req, reply) => {
    await release(d.db, game(req).id, me(req));
    return reply.code(204).send();
  });
  app.post('/api/games/:id/lock/takeover', { config: { action: 'lock.takeover', ...G } }, async (req) => {
    const r = await takeover(d.db, game(req).id, me(req), d.now());
    await audit(d, {
      userId: me(req).id,
      action: 'lock_takeover',
      objectType: 'game',
      objectId: game(req).id,
      after: r,
      ip: req.ip,
      requestId: req.id,
    });
    return lockView(d.db, game(req).id, me(req), d.now());
  });

  // Đề xuất thay đổi (FR-WEB-12, 62; AC-08-03).
  app.get('/api/games/:id/proposals', { config: { action: 'game.view', ...G } }, async (req) => ({
    items: await listProposals(d, game(req), (req.query as { status?: string }).status),
  }));
  app.get('/api/games/:id/proposals/:pid', { config: { action: 'game.view', ...G } }, async (req) =>
    getProposal(d, game(req), p(req)['pid'] ?? ''),
  );
  app.post('/api/games/:id/proposals/:pid/approve', { config: { action: 'game.edit', ...G } }, async (req) => {
    const ids = b(req)['opIds'];
    if (ids !== undefined && (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string')))
      throw new AppError('ERR-GEN-400', { chiTiet: 'opIds[]' }, '/opIds');
    return approveProposal(d, me(req), game(req), p(req)['pid'] ?? '', (ids as string[] | undefined) ?? 'all');
  });
  app.post('/api/games/:id/proposals/:pid/reject', { config: { action: 'game.edit', ...G } }, async (req) =>
    rejectProposal(d, me(req), game(req), p(req)['pid'] ?? ''),
  );

  // Editor hội thoại (FR-DLG-29, 31).
  app.post('/api/games/:id/dialogue/check', { config: { action: 'game.view', ...G } }, async (req) => ({
    issues: await checkTree(d, game(req), b(req)['dialogue']),
  }));
  app.post('/api/games/:id/dialogue/draft', { config: { action: 'game.edit', ...G } }, async (req) =>
    startDraft(d, me(req), game(req), { npc: String(b(req)['npc'] ?? ''), text: String(b(req)['text'] ?? '') }),
  );
  app.post('/api/games/:id/dialogue/draft/:rid/relay', { config: { action: 'game.edit', ...G } }, async (req) =>
    relayDraft(d, me(req), game(req), p(req)['rid'] ?? '', req.body as RelayResult),
  );

  // Duyệt asset (FR-AST-34, 35; FR-WEB-15, 23).
  app.get('/api/games/:id/assets', { config: { action: 'game.view', ...G } }, async (req) => ({
    items: await listAssets(d, game(req), (req.query as { status?: string }).status),
  }));
  app.get('/api/games/:id/assets/:aid/history', { config: { action: 'game.view', ...G } }, async (req) => ({
    items: (await assetHistory(d, game(req), p(req)['aid'] ?? '')).map((r) => ({ ...r, at: r.at.toISOString() })),
  }));
  app.post('/api/games/:id/assets/:aid/:ver/review', { config: { action: 'asset.review', ...G } }, async (req) => {
    const x = b(req);
    const decision = x['decision'] === 'duyet' || x['decision'] === 'tu_choi' ? x['decision'] : null;
    if (!decision) throw new AppError('ERR-GEN-400', { chiTiet: 'decision duyet|tu_choi' }, '/decision');
    return reviewAsset(d, me(req), game(req), {
      assetId: p(req)['aid'] ?? '',
      version: Number(p(req)['ver']),
      decision,
      ...(typeof x['reason'] === 'string' ? { reason: x['reason'] } : {}),
      ...(typeof x['note'] === 'string' ? { note: x['note'] } : {}),
    });
  });
  // Ảnh turntable/ảnh trong cảnh của thẻ duyệt (khoá kho đối tượng ghi sẵn trong assets.images; chỉ PNG/JPEG/WebP).
  app.get('/api/games/:id/assets/:aid/:ver/image/:i', { config: { action: 'game.view', ...G } }, async (req, reply) => {
    const a = (await listAssets(d, game(req))).find(
      (x) => x.assetId === p(req)['aid'] && x.version === Number(p(req)['ver']),
    );
    const key = a?.images[Number(p(req)['i'])];
    const type = key?.endsWith('.png')
      ? 'image/png'
      : key?.endsWith('.webp')
        ? 'image/webp'
        : key && /\.jpe?g$/.test(key)
          ? 'image/jpeg'
          : null;
    const body = key && type ? await d.objects.get(key) : null;
    if (!body || !type) throw new AppError('ERR-GEN-404');
    return reply.header('content-type', type).header('cross-origin-resource-policy', 'same-origin').send(body);
  });
  app.post('/api/games/:id/assets/approve-grid', { config: { action: 'asset.review', ...G } }, async (req) => {
    const items = b(req)['items'];
    if (!Array.isArray(items)) throw new AppError('ERR-GEN-400', { chiTiet: 'items[]' }, '/items');
    const keys = items.map((i: { assetId?: unknown; version?: unknown }) => ({
      assetId: String(i.assetId ?? ''),
      version: Number(i.version),
    }));
    return { approved: await approveGrid(d, me(req), game(req), keys) };
  });
}
