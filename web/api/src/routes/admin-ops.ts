// Quản trị W2 (MOD-WEB-24): EP-WEB-35 hạn mức, EP-WEB-44 tổng quan, EP-WEB-45 hệ thống + job, EP-WEB-46 huỷ/thử lại,
// EP-WEB-47 kiểm toán (lọc, CSV), EP-WEB-48 danh sách game, EP-WEB-51 thông báo hệ thống.
// FR-WEB-06, 07, 48, 51…54, 58. T-0078.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, desc, eq, gte, ilike, isNull, lt, lte, sql } from 'drizzle-orm';

import { AppError, JOB_TYPES, type AnnouncementView, type JobType } from '@gamestudio/web-shared';

import { announcements, auditLog, games, jobs, quotas, storageUsage, users } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { SessionUser } from '../http/types.js';
import { overview, system, type AdminOverview } from '../services/admin-ops.js';
import { audit } from '../services/audit.js';
import { cancelJob, createJob, getJob, toView } from '../services/jobs.js';
import type { Latency } from '../services/metrics.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const STATUS = ['Cho', 'DangChay', 'Xong', 'Loi', 'DaHuy'] as const;
const CSV_MAX = 10_000;

const csvCell = (v: unknown): string => {
  let s = v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // chống chèn công thức bảng tính
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function adminOpsRoutes(app: FastifyInstance, d: AppDeps, lat: Latency): void {
  const me = (req: FastifyRequest) => req.user as SessionUser;
  const ctx = (req: FastifyRequest) => ({ ip: req.ip, requestId: req.id });
  const cap = d.config.objectCapacityBytes ?? null;
  let cache: { at: number; v: AdminOverview } | null = null;

  app.get('/api/admin/overview', { config: { action: 'admin.overview' } }, async () => {
    if (cache && d.now() - cache.at < 30_000) return cache.v;
    const v = await overview(d, lat.p95(d.now()), cap);
    cache = { at: d.now(), v };
    return v;
  });
  app.get('/api/admin/system', { config: { action: 'admin.overview' } }, async () => system(d, lat.p95(d.now()), cap));

  app.get('/api/admin/jobs', { config: { action: 'admin.overview' } }, async (req) => {
    const q = req.query as { status?: string; type?: string; before?: string };
    const cond = [];
    const st = STATUS.find((s) => s === q.status);
    if (st) cond.push(eq(jobs.status, st));
    const ty = JOB_TYPES.find((t) => t === q.type);
    if (ty) cond.push(eq(jobs.type, ty as JobType));
    if (q.before) cond.push(lt(jobs.createdAt, new Date(q.before)));
    const rows = await d.db
      .select({ j: jobs, gameName: games.name, requestedByName: users.name })
      .from(jobs)
      .leftJoin(games, eq(games.id, jobs.gameId))
      .leftJoin(users, eq(users.id, jobs.requestedBy))
      .where(and(...cond))
      .orderBy(desc(jobs.createdAt))
      .limit(51);
    const items = rows
      .slice(0, 50)
      .map((r) => ({ ...toView(r.j), gameName: r.gameName, requestedByName: r.requestedByName }));
    const last = items.at(-1);
    return rows.length > 50 && last ? { items, next: last.createdAt } : { items };
  });

  const reason = (req: FastifyRequest): string => {
    const r = (req.body as { reason?: unknown } | undefined)?.reason;
    if (typeof r !== 'string' || r.trim().length < 3 || r.length > 500)
      throw new AppError('ERR-GEN-400', { chiTiet: 'lý do 3–500 ký tự' }, '/reason');
    return r.trim();
  };
  app.post('/api/admin/jobs/:id/cancel', { config: { action: 'admin.jobs' } }, async (req, reply) => {
    const why = reason(req);
    const j = await getJob(d.db, (req.params as { id: string }).id);
    if (!j) throw new AppError('ERR-GEN-404');
    const r = await cancelJob(d, j, me(req).id, true);
    await audit(d, {
      userId: me(req).id,
      action: 'job_cancel_admin',
      objectType: 'job',
      objectId: j.id,
      after: { reason: why },
      ...ctx(req),
    });
    return reply.code(202).send(r);
  });
  app.post('/api/admin/jobs/:id/retry', { config: { action: 'admin.jobs' } }, async (req, reply) => {
    const why = reason(req);
    const j = await getJob(d.db, (req.params as { id: string }).id);
    if (!j) throw new AppError('ERR-GEN-404');
    if (j.status !== 'Loi' && j.status !== 'DaHuy')
      throw new AppError('ERR-GEN-400', { chiTiet: 'chỉ thử lại job Loi/DaHuy' });
    const g = (await d.db.select().from(games).where(eq(games.id, j.gameId)))[0];
    if (!g || g.status === 'DaXoa') throw new AppError('ERR-GEN-404');
    const out = await createJob(d, me(req), g, j.type, {
      params: j.params as object,
      retryOf: j.id,
      requestedBy: j.requestedBy,
    });
    await audit(d, {
      userId: me(req).id,
      action: 'job_retry_admin',
      objectType: 'job',
      objectId: j.id,
      after: { reason: why, newJobId: out.job.id },
      ...ctx(req),
    });
    return reply.code(202).send({ status: out.job.status, jobId: out.job.id });
  });

  // EP-WEB-47 (FR-WEB-53): chỉ đọc; lọc thời gian, người, hành động, loại/đối tượng; CSV ≤ 10.000 dòng.
  app.get('/api/admin/audit', { config: { action: 'admin.audit' } }, async (req, reply) => {
    const q = req.query as Record<string, string | undefined>;
    const cond = [];
    if (q['from'] && DAY.test(q['from'])) cond.push(gte(auditLog.at, new Date(`${q['from']}T00:00:00+07:00`)));
    if (q['to'] && DAY.test(q['to'])) cond.push(lte(auditLog.at, new Date(`${q['to']}T23:59:59+07:00`)));
    if (q['user']) cond.push(eq(auditLog.userId, q['user']));
    if (q['action']) cond.push(eq(auditLog.action, q['action']));
    if (q['objectType']) cond.push(eq(auditLog.objectType, q['objectType']));
    if (q['object']) cond.push(eq(auditLog.objectId, q['object']));
    if (q['format'] === 'csv') {
      const rows = await d.db
        .select()
        .from(auditLog)
        .where(and(...cond))
        .orderBy(desc(auditLog.id))
        .limit(CSV_MAX);
      const head = 'id,at,user_id,action,object_type,object_id,before,after,ip,request_id';
      const body = rows.map((r) =>
        [r.id, r.at.toISOString(), r.userId, r.action, r.objectType, r.objectId, r.before, r.after, r.ip, r.requestId]
          .map(csvCell)
          .join(','),
      );
      return reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', 'attachment; filename="audit.csv"')
        .send('﻿' + [head, ...body].join('\r\n') + '\r\n');
    }
    if (q['before'] && /^\d+$/.test(q['before'])) cond.push(lt(auditLog.id, Number(q['before'])));
    const rows = await d.db
      .select()
      .from(auditLog)
      .where(and(...cond))
      .orderBy(desc(auditLog.id))
      .limit(101);
    const items = rows.slice(0, 100).map((r) => ({ ...r, at: r.at.toISOString() }));
    const last = items.at(-1);
    return rows.length > 100 && last ? { items, next: String(last.id) } : { items };
  });

  // EP-WEB-48 (FR-WEB-54): mọi game; mở game chỉ đọc qua quyền READ_ACTIONS của quản trị không thành viên.
  app.get('/api/admin/games', { config: { action: 'admin.moderation' } }, async (req) => {
    const q = req.query as { q?: string; owner?: string; status?: string; before?: string };
    const cond = [];
    if (q.q) cond.push(ilike(games.name, `%${q.q.replace(/[%_\\]/g, '\\$&').slice(0, 80)}%`));
    if (q.owner) cond.push(eq(games.ownerId, q.owner));
    if (q.status === 'DangLam' || q.status === 'LuuTru' || q.status === 'DaXoa') cond.push(eq(games.status, q.status));
    if (q.before) cond.push(lt(games.updatedAt, new Date(q.before)));
    const rows = await d.db
      .select({
        g: games,
        ownerName: users.name,
        bytes: storageUsage.bytes,
        // W4 (T-0090): số bản xuất bản chưa gỡ, số link còn mở.
        pubs: sql<number>`(select count(*)::int from publications p where p.game_id = ${games.id} and p.taken_down_at is null)`,
        links: sql<number>`(select count(*)::int from share_links l where l.game_id = ${games.id} and l.revoked_at is null)`,
      })
      .from(games)
      .leftJoin(users, eq(users.id, games.ownerId))
      .leftJoin(storageUsage, eq(storageUsage.gameId, games.id))
      .where(and(...cond))
      .orderBy(desc(games.updatedAt))
      .limit(51);
    const items = rows.slice(0, 50).map((r) => ({
      id: r.g.id,
      name: r.g.name,
      status: r.g.status,
      ownerId: r.g.ownerId,
      ownerName: r.ownerName,
      currentVersion: r.g.currentVersion,
      updatedAt: r.g.updatedAt.toISOString(),
      bytes: r.bytes ?? 0,
      publications: r.pubs,
      openLinks: r.links,
    }));
    const last = items.at(-1);
    return rows.length > 50 && last ? { items, next: last.updatedAt } : { items };
  });

  // EP-WEB-35 (FR-WEB-06, 07): mặc định ('*') + theo người; đổi có hiệu lực ngay (đọc thẳng CSDL mỗi lần kiểm).
  app.get('/api/admin/quotas', { config: { action: 'admin.quotas' } }, async () => {
    const rows = await d.db.select().from(quotas);
    return {
      items: rows.map((r) => ({ ...r, aiUsdPerDay: Number(r.aiUsdPerDay), updatedAt: r.updatedAt.toISOString() })),
    };
  });
  app.put('/api/admin/quotas', { config: { action: 'admin.quotas' } }, async (req) => {
    const b = (req.body ?? {}) as { users?: unknown };
    if (!Array.isArray(b.users) || b.users.length === 0 || b.users.length > 200)
      throw new AppError('ERR-GEN-400', { chiTiet: 'users 1–200 mục' }, '/users');
    const num = (v: unknown, lo: number, hi: number, f: string) => {
      if (v === undefined) return undefined;
      const n = Number(v);
      if (!Number.isFinite(n) || n < lo || n > hi)
        throw new AppError('ERR-GEN-400', { chiTiet: `${f} ${lo}–${hi}` }, `/${f}`);
      return n;
    };
    for (const raw of b.users as Record<string, unknown>[]) {
      const userId = raw['userId'];
      if (typeof userId !== 'string' || userId === '')
        throw new AppError('ERR-GEN-400', { chiTiet: 'userId' }, '/userId');
      const set = {
        ...(num(raw['aiUsdPerDay'], 0, 1000, 'aiUsdPerDay') !== undefined
          ? { aiUsdPerDay: String(raw['aiUsdPerDay']) }
          : {}),
        ...(num(raw['concurrentJobs'], 0, 20, 'concurrentJobs') !== undefined
          ? { concurrentJobs: Number(raw['concurrentJobs']) }
          : {}),
        ...(num(raw['storageGb'], 0, 10_000, 'storageGb') !== undefined ? { storageGb: Number(raw['storageGb']) } : {}),
        ...(num(raw['maxGames'], 0, 1000, 'maxGames') !== undefined ? { maxGames: Number(raw['maxGames']) } : {}),
      };
      const before = (await d.db.select().from(quotas).where(eq(quotas.userId, userId)))[0] ?? null;
      const values = { ...set, updatedBy: me(req).id, updatedAt: new Date(d.now()) };
      await d.db
        .insert(quotas)
        .values({ userId, ...values })
        .onConflictDoUpdate({ target: quotas.userId, set: values });
      await audit(d, {
        userId: me(req).id,
        action: 'quota_change',
        objectType: 'user',
        objectId: userId,
        before,
        after: set,
        ...ctx(req),
      });
    }
    return { ok: true };
  });

  // EP-WEB-51 (FR-WEB-58): văn bản thuần ≤ 200 ký tự, mức ThongTin/CanhBao, khoảng hiện.
  const toAnn = (r: typeof announcements.$inferSelect): AnnouncementView => ({
    id: r.id,
    text: r.text,
    level: r.level,
    showFrom: r.showFrom.toISOString(),
    showUntil: r.showUntil.toISOString(),
  });
  const parseAnn = (body: unknown) => {
    const b = (body ?? {}) as Record<string, unknown>;
    const text = typeof b['text'] === 'string' ? b['text'].trim() : '';
    if (text.length < 1 || text.length > 200)
      throw new AppError('ERR-GEN-400', { chiTiet: 'nội dung 1–200 ký tự' }, '/text');
    const level = b['level'] === 'CanhBao' ? 'CanhBao' : b['level'] === 'ThongTin' ? 'ThongTin' : null;
    if (!level) throw new AppError('ERR-GEN-400', { chiTiet: 'level ThongTin|CanhBao' }, '/level');
    const from = new Date(String(b['showFrom'] ?? ''));
    const until = new Date(String(b['showUntil'] ?? ''));
    if (Number.isNaN(from.getTime()) || Number.isNaN(until.getTime()) || until <= from)
      throw new AppError('ERR-GEN-400', { chiTiet: 'showFrom < showUntil' }, '/showUntil');
    return { text, level, showFrom: from, showUntil: until } as const;
  };
  app.get('/api/admin/announcements', { config: { action: 'admin.announce' } }, async () => ({
    items: (
      await d.db
        .select()
        .from(announcements)
        .where(isNull(announcements.deletedAt))
        .orderBy(desc(announcements.showFrom))
    ).map(toAnn),
  }));
  app.post('/api/admin/announcements', { config: { action: 'admin.announce' } }, async (req, reply) => {
    const a = parseAnn(req.body);
    const row = (
      await d.db
        .insert(announcements)
        .values({ id: d.newId(), ...a, createdBy: me(req).id })
        .returning()
    )[0];
    if (!row) throw new AppError('ERR-GEN-500', { requestId: req.id });
    await audit(d, {
      userId: me(req).id,
      action: 'announce',
      objectType: 'announcement',
      objectId: row.id,
      after: { text: a.text, level: a.level },
      ...ctx(req),
    });
    return reply.code(201).send(toAnn(row));
  });
  app.patch('/api/admin/announcements/:aid', { config: { action: 'admin.announce' } }, async (req) => {
    const a = parseAnn(req.body);
    const id = (req.params as { aid: string }).aid;
    const r = await d.db.update(announcements).set(a).where(eq(announcements.id, id)).returning();
    if (!r[0]) throw new AppError('ERR-GEN-404');
    await audit(d, {
      userId: me(req).id,
      action: 'announce',
      objectType: 'announcement',
      objectId: id,
      after: { text: a.text, level: a.level },
      ...ctx(req),
    });
    return toAnn(r[0]);
  });
  app.delete('/api/admin/announcements/:aid', { config: { action: 'admin.announce' } }, async (req, reply) => {
    const id = (req.params as { aid: string }).aid;
    await d.db
      .update(announcements)
      .set({ deletedAt: new Date(d.now()) })
      .where(eq(announcements.id, id));
    await audit(d, {
      userId: me(req).id,
      action: 'announce_delete',
      objectType: 'announcement',
      objectId: id,
      ...ctx(req),
    });
    return reply.code(204).send();
  });
  app.get('/api/announcements', { config: { action: 'authenticated' } }, async () => {
    const now = new Date(d.now());
    const rows = await d.db
      .select()
      .from(announcements)
      .where(and(isNull(announcements.deletedAt), lte(announcements.showFrom, now), gte(announcements.showUntil, now)))
      .orderBy(desc(announcements.showFrom));
    return { items: rows.map(toAnn) };
  });
}
