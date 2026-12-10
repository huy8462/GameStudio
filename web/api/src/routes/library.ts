// Route kho asset chung, thành viên, tải lên, xuất/nhập gói, brief suy ngược (EP-WEB-21, 25, 27, 28, 53; FR-AST-36…38,
// FR-WEB-34, 35, 57, 66, 67, 69; FR-INT-32). T-0091…T-0093.
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { AppError, UPLOAD_PART_BYTES } from '@gamestudio/web-shared';

import type { AppDeps } from '../deps.js';
import { authorizeGame } from '../http/guards.js';
import type { GameRow, SessionUser } from '../http/types.js';
import { startReverse } from '../services/intake.js';
import { createJob, getJob } from '../services/jobs.js';
import { adminAssets, deleteAsset, deprecateAsset, searchLibrary, useAsset } from '../services/library.js';
import { briefState, importInto, importNew, validateImport } from '../services/packages.js';
import { listMembers, lookupUser } from '../services/sharing.js';
import { completeUpload, createUpload, putPart } from '../services/uploads.js';

export function libraryRoutes(app: FastifyInstance, d: AppDeps): void {
  const me = (req: FastifyRequest) => req.user as SessionUser;
  const game = (req: FastifyRequest) => req.game as GameRow;
  const ctx = (req: FastifyRequest) => ({ ip: req.ip, requestId: req.id });
  const G = { gameParam: 'id' } as const;

  // Kho asset chung.
  app.get('/api/assets', { config: { action: 'authenticated' } }, async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const maxTri = q['maxTri'] ? Number(q['maxTri']) : undefined;
    return {
      items: await searchLibrary(d, {
        ...(q['q'] ? { q: q['q'] } : {}),
        ...(q['kind'] ? { kind: q['kind'] } : {}),
        ...(q['tag'] ? { tag: q['tag'] } : {}),
        ...(q['source'] ? { source: q['source'] } : {}),
        ...(q['license'] ? { license: q['license'] } : {}),
        ...(q['status'] ? { status: q['status'] } : {}),
        ...(maxTri !== undefined && Number.isFinite(maxTri) ? { maxTri } : {}),
      }),
    };
  });
  app.post('/api/games/:id/assets/use', { config: { action: 'game.edit', ...G } }, async (req) =>
    useAsset(d, me(req), game(req), (req.body ?? {}) as object),
  );
  const key = (req: FastifyRequest) => {
    const p = req.params as { owner: string; assetId: string; version: string };
    return { owner: p.owner, assetId: p.assetId, version: Number(p.version) };
  };
  app.post('/api/assets/:owner/:assetId/:version/deprecate', { config: { action: 'authenticated' } }, async (req) =>
    deprecateAsset(
      d,
      me(req),
      key(req),
      (req.body as { replacementId?: unknown } | undefined)?.replacementId,
      ctx(req),
    ),
  );
  app.delete('/api/assets/:owner/:assetId/:version', { config: { action: 'authenticated' } }, async (req) => {
    await deleteAsset(d, me(req), key(req), ctx(req));
    return { ok: true };
  });
  app.get('/api/admin/assets', { config: { action: 'admin.moderation' } }, async (req) => {
    const q = req.query as { missing?: string; license?: string; status?: string };
    return {
      items: await adminAssets(d, {
        ...(q.missing === '1' ? { missing: true } : {}),
        ...(q.license ? { license: q.license } : {}),
        ...(q.status ? { status: q.status } : {}),
      }),
    };
  });

  // Thành viên (FR-WEB-35): danh sách + tìm theo email (khớp tuyệt đối).
  app.get('/api/games/:id/members', { config: { action: 'game.view', ...G } }, async (req) => ({
    items: await listMembers(d, game(req).id),
  }));
  app.get('/api/users/lookup', { config: { action: 'authenticated' } }, async (req) => {
    const u = await lookupUser(d, String((req.query as { email?: string }).email ?? ''));
    if (!u) throw new AppError('ERR-GEN-404');
    return u;
  });

  // Tải lên theo phần.
  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer', bodyLimit: UPLOAD_PART_BYTES },
    (_r, body, done) => done(null, body),
  );
  app.post('/api/uploads', { config: { action: 'game.import' } }, async (req, reply) =>
    reply.code(201).send(await createUpload(d, me(req))),
  );
  app.put(
    '/api/uploads/:id/parts/:k',
    { config: { action: 'game.import' }, bodyLimit: UPLOAD_PART_BYTES },
    async (req) => {
      const p = req.params as { id: string; k: string };
      return putPart(d, me(req), p.id, Number(p.k), req.body);
    },
  );
  app.post('/api/uploads/:id/complete', { config: { action: 'game.import' } }, async (req) =>
    completeUpload(d, me(req), (req.params as { id: string }).id),
  );

  // Nhập gói.
  app.post('/api/games/import/validate', { config: { action: 'game.import' } }, async (req) =>
    validateImport(d, me(req), (req.body ?? {}) as object),
  );
  app.post('/api/games/import', { config: { action: 'game.import' } }, async (req, reply) =>
    reply.code(201).send(await importNew(d, me(req), (req.body ?? {}) as object, ctx(req))),
  );
  app.post('/api/games/:id/import', { config: { action: 'game.import_into', ...G } }, async (req) =>
    importInto(d, me(req), game(req).id, (req.body ?? {}) as object, ctx(req)),
  );
  app.get('/api/games/:id/brief/state', { config: { action: 'game.view', ...G } }, async (req) => ({
    status: await briefState(d, game(req).id),
  }));
  app.post('/api/games/:id/brief/reverse', { config: { action: 'game.brief_confirm', ...G } }, async (req) =>
    startReverse(d, me(req), game(req).id),
  );

  // Xuất gói (job export → private/exports/<gameId>/<jobId>.zip).
  app.post('/api/games/:id/export', { config: { action: 'game.export', ...G } }, async (req, reply) => {
    const r = await createJob(d, me(req), game(req), 'export');
    return reply.code(202).send({ jobId: r.job.id, ...(r.warning ? { warning: r.warning } : {}) });
  });
  app.get('/api/jobs/:id/download', { config: { action: 'authenticated' } }, async (req, reply) => {
    const j = await getJob(d.db, (req.params as { id: string }).id);
    if (!j || j.type !== 'export' || j.status !== 'Xong' || !j.outputRef) throw new AppError('ERR-GEN-404');
    await authorizeGame(d, me(req), j.gameId, 'game.export');
    const size = await d.objects.size(j.outputRef);
    if (size === null) throw new AppError('ERR-GEN-404');
    return reply
      .header('content-type', 'application/zip')
      .header('content-disposition', `attachment; filename="${j.gameId}-v${j.dataVersion}.zip"`)
      .header('content-length', String(size))
      .send(d.objects.stream(j.outputRef));
  });
}
