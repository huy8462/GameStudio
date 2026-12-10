// Route phiên bản, tiến độ, nâng cấp, sử dụng của tôi (EP-WEB-26, 52, 54; OIU-WEB-04; FR-WEB-31…33, 60…63, 68;
// FR-INT-34; AC-08-08). T-0076, T-0077.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';

import { AppError } from '@gamestudio/web-shared';

import { upgradeCandidates } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { GameRow, SessionUser } from '../http/types.js';
import { audit } from '../services/audit.js';
import { diffData } from '../services/diff.js';
import { createJob } from '../services/jobs.js';
import { myUsage } from '../services/quota.js';
import { getStatus } from '../services/status.js';
import {
  filePatch,
  listVersions,
  markVersion,
  readHead,
  readVersion,
  restoreVersion,
  writeVersion,
} from '../services/versions.js';
import type { Db } from '../db/client.js';

const num = (v: unknown, field: string): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1)
    throw new AppError('ERR-GEN-400', { chiTiet: `${field} là số nguyên ≥ 1` }, `/${field}`);
  return n;
};

export function versionRoutes(app: FastifyInstance, d: AppDeps): void {
  const me = (req: FastifyRequest) => req.user as SessionUser;
  const game = (req: FastifyRequest) => req.game as GameRow;
  const p = (req: FastifyRequest) => req.params as Record<string, string>;
  const G = { gameParam: 'id' } as const;

  app.get('/api/me/usage', { config: { action: 'authenticated' } }, async (req) => myUsage(d, me(req).id));

  app.get('/api/games/:id/versions', { config: { action: 'game.view', ...G } }, async (req) => {
    const q = req.query as { before?: string };
    return listVersions(d.db, game(req).id, q.before ? Number(q.before) : undefined);
  });
  app.get('/api/games/:id/versions/:a/diff/:b', { config: { action: 'game.view', ...G } }, async (req) => {
    const a = await readVersion(d.db, game(req).id, num(p(req)['a'], 'a'));
    const b = await readVersion(d.db, game(req).id, num(p(req)['b'], 'b'));
    return { a: a.version, b: b.version, changes: diffData(a.data, b.data) };
  });
  app.post('/api/games/:id/versions/:n/restore', { config: { action: 'game.edit', ...G } }, async (req) => {
    const n = num(p(req)['n'], 'n');
    const r = await restoreVersion(d.db, game(req).id, n, me(req).id, new Date(d.now()));
    await audit(d, {
      userId: me(req).id,
      action: 'version_restore',
      objectType: 'game',
      objectId: game(req).id,
      after: { from: n, version: r.version },
      ip: req.ip,
      requestId: req.id,
    });
    return r;
  });
  app.patch('/api/games/:id/versions/:n', { config: { action: 'game.edit', ...G } }, async (req) => {
    const b = (req.body ?? {}) as { name?: unknown; starred?: unknown };
    await markVersion(d.db, game(req).id, num(p(req)['n'], 'n'), {
      ...(typeof b.name === 'string' || b.name === null ? { name: b.name } : {}),
      ...(typeof b.starred === 'boolean' ? { starred: b.starred } : {}),
    });
    return { ok: true };
  });

  // EP-WEB-52 + FR-INT-34: báo cáo tiến độ kèm tóm tắt tiếng Việt cho tin đầu chat khi mở lại game.
  app.get('/api/games/:id/status', { config: { action: 'game.status', ...G } }, async (req, reply) => {
    const s = await getStatus(d, game(req).id);
    const etag = `"${s.report.dataVersion}-${s.report.stage}-${JSON.stringify(s.report.flags).length}"`;
    if (req.headers['if-none-match'] === etag && s.cached) return reply.code(304).send();
    reply.header('etag', etag);
    return s;
  });

  // EP-WEB-54 (FR-WEB-68): nâng cấp là job khe nặng; chấp nhận mới ghi GameVersion nguồn upgrade.
  app.post('/api/games/:id/upgrade', { config: { action: 'game.upgrade', ...G } }, async (req, reply) => {
    const head = await readHead(d.db, game(req).id);
    const out = await createJob(d, me(req), game(req), 'upgrade', { params: { baseVersion: head.version } });
    return reply.code(202).send({ jobId: out.job.id, ...(out.warning ? { warning: out.warning } : {}) });
  });
  const candidate = async (req: FastifyRequest) => {
    const c = (
      await d.db
        .select()
        .from(upgradeCandidates)
        .where(and(eq(upgradeCandidates.jobId, p(req)['jobId'] ?? ''), eq(upgradeCandidates.gameId, game(req).id)))
    )[0];
    if (!c) throw new AppError('ERR-GEN-404');
    return c;
  };
  app.get('/api/games/:id/upgrade/:jobId', { config: { action: 'game.view', ...G } }, async (req) => {
    const c = await candidate(req);
    return { jobId: c.jobId, baseVersion: c.baseVersion, status: c.status, report: c.report };
  });
  app.post('/api/games/:id/upgrade/:jobId/accept', { config: { action: 'game.upgrade', ...G } }, async (req) => {
    const c = await candidate(req);
    if (c.status !== 'cho') throw new AppError('ERR-GEN-400', { chiTiet: `ứng viên đã ${c.status}` });
    const snap = (await d.objects.getSnapshot(c.candidateRef)) as { data: Record<string, unknown> };
    const r = await d.db.transaction(async (txr) => {
      const tx = txr as unknown as Db;
      const head = await readHead(tx, game(req).id);
      if (head.version !== c.baseVersion) throw new AppError('ERR-WEB-07', { latestVersion: head.version });
      const v = await writeVersion(tx, {
        gameId: game(req).id,
        authorId: me(req).id,
        at: new Date(d.now()),
        source: 'upgrade',
        summary: 'Nâng cấp engine/schema',
        data: snap.data,
        patch: filePatch(head.data, snap.data),
      });
      await tx
        .update(upgradeCandidates)
        .set({ status: 'chap_nhan', decidedBy: me(req).id, decidedAt: new Date(d.now()) })
        .where(eq(upgradeCandidates.jobId, c.jobId));
      return v;
    });
    await audit(d, {
      userId: me(req).id,
      action: 'game_upgrade',
      objectType: 'game',
      objectId: game(req).id,
      after: { jobId: c.jobId, version: r.version },
      ip: req.ip,
      requestId: req.id,
    });
    return { version: r.version };
  });
  app.post('/api/games/:id/upgrade/:jobId/reject', { config: { action: 'game.upgrade', ...G } }, async (req) => {
    const c = await candidate(req);
    await d.db
      .update(upgradeCandidates)
      .set({ status: 'bo', decidedBy: me(req).id, decidedAt: new Date(d.now()) })
      .where(eq(upgradeCandidates.jobId, c.jobId));
    return { status: 'bo' };
  });
}
