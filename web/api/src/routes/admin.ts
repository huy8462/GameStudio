// Quản trị W1 (MOD-WEB-16): EP-WEB-33 lời mời, EP-WEB-34 khoá/đổi vai trò, EP-WEB-36 sử dụng, EP-WEB-37 cấu hình AI,
// EP-WEB-47 kiểm toán (đọc). FR-WEB-01, 03, 42, 43, 49.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, desc, gte, lt, lte } from 'drizzle-orm';

import { AppError, type AiConfigView, type SysRole } from '@gamestudio/web-shared';

import { aiConfig, auditLog } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { SessionUser } from '../http/types.js';
import { cancelInvite, invite, listInvites, listUsers, patchUser } from '../services/users.js';
import { usageReport, vnDay, type UsageGroup } from '../services/usage.js';
import { audit } from '../services/audit.js';

const ROLES: readonly SysRole[] = ['admin', 'creator', 'viewer'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Hỏi ai-gateway dịch vụ nào đã có khoá (chỉ trả có/không, FR-WEB-43). */
async function configured(d: AppDeps): Promise<Record<string, boolean>> {
  if (!d.config.gateway) return {};
  try {
    const r = await fetch(`${d.config.gateway.url}/internal/configured`, {
      headers: { authorization: `Bearer ${d.config.gateway.token}` },
      signal: AbortSignal.timeout(3000),
    });
    return r.ok ? ((await r.json()) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export function adminRoutes(app: FastifyInstance, d: AppDeps): void {
  const ctx = (req: FastifyRequest) => ({ ip: req.ip, requestId: req.id });
  const me = (req: FastifyRequest) => req.user as SessionUser;

  app.get('/api/admin/invites', { config: { action: 'admin.users' } }, async () => ({ items: await listInvites(d) }));
  app.post('/api/admin/invites', { config: { action: 'admin.users' } }, async (req, reply) => {
    const b = (req.body ?? {}) as { email?: unknown; role?: unknown; quotaInit?: unknown };
    if (typeof b.email !== 'string' || !ROLES.includes(b.role as SysRole))
      throw new AppError('ERR-GEN-400', { chiTiet: 'email, role' });
    const q = b.quotaInit && typeof b.quotaInit === 'object' ? (b.quotaInit as Record<string, number>) : undefined;
    const v = await invite(
      d,
      me(req),
      { email: b.email, role: b.role as SysRole, ...(q ? { quotaInit: q } : {}) },
      ctx(req),
    );
    return reply.code(201).send(v);
  });
  app.delete('/api/admin/invites/:inviteId', { config: { action: 'admin.users' } }, async (req, reply) => {
    await cancelInvite(d, me(req), (req.params as { inviteId: string }).inviteId, ctx(req));
    return reply.code(204).send();
  });

  app.get('/api/admin/users', { config: { action: 'admin.users' } }, async () => ({ items: await listUsers(d) }));
  app.patch('/api/admin/users/:userId', { config: { action: 'admin.users' } }, async (req) => {
    const b = (req.body ?? {}) as { status?: unknown; role?: unknown };
    const status = b.status === 'HoatDong' || b.status === 'BiKhoa' ? b.status : undefined;
    const role = ROLES.includes(b.role as SysRole) ? (b.role as SysRole) : undefined;
    if (!status && !role) throw new AppError('ERR-GEN-400', { chiTiet: 'status hoặc role' });
    return patchUser(
      d,
      me(req),
      (req.params as { userId: string }).userId,
      { ...(status ? { status } : {}), ...(role ? { role } : {}) },
      ctx(req),
    );
  });

  app.get('/api/admin/usage', { config: { action: 'admin.usage' } }, async (req) => {
    const q = req.query as { from?: string; to?: string; groupBy?: string };
    const to = q.to && DAY.test(q.to) ? q.to : vnDay(d.now());
    const from = q.from && DAY.test(q.from) ? q.from : vnDay(d.now() - 29 * 86400_000);
    const g = (['day', 'user', 'game', 'task', 'service'] as const).find((x) => x === q.groupBy) ?? 'day';
    return { from, to, groupBy: g, rows: await usageReport(d, from, to, g as UsageGroup) };
  });

  app.get('/api/admin/config', { config: { action: 'admin.config' } }, async () => {
    const ok = await configured(d);
    const rows = await d.db.select().from(aiConfig).orderBy(aiConfig.task);
    const ai: AiConfigView[] = rows.map((r) => ({
      task: r.task,
      provider: r.provider,
      model: r.model,
      rpm: r.rpm,
      enabled: r.enabled,
      priceUnit: r.priceUnit === null ? null : Number(r.priceUnit),
      configured: ok[r.provider] === true,
    }));
    return { ai, claudeCode: 'cau-noi-may-nguoi-dung' };
  });
  app.put('/api/admin/config', { config: { action: 'admin.config' } }, async (req) => {
    const b = (req.body ?? {}) as { ai?: unknown };
    if (!Array.isArray(b.ai)) throw new AppError('ERR-GEN-400', { chiTiet: 'ai[]' });
    for (const x of b.ai as Record<string, unknown>[]) {
      if ('key' in x || 'apiKey' in x)
        throw new AppError('ERR-GEN-400', { chiTiet: 'khoá chỉ đặt bằng biến môi trường' });
      const provider = x['provider'];
      if (
        typeof x['task'] !== 'string' ||
        (provider !== 'gemini' && provider !== 'elevenlabs') ||
        typeof x['model'] !== 'string'
      )
        throw new AppError('ERR-GEN-400', { chiTiet: 'task, provider, model' });
      const row = {
        task: x['task'],
        provider,
        model: x['model'],
        rpm: typeof x['rpm'] === 'number' ? Math.max(1, Math.min(600, Math.round(x['rpm']))) : 10,
        enabled: x['enabled'] !== false,
        priceUnit: typeof x['priceUnit'] === 'number' ? String(x['priceUnit']) : null,
        updatedBy: me(req).id,
        updatedAt: new Date(d.now()),
      } as const;
      await d.db.insert(aiConfig).values(row).onConflictDoUpdate({ target: aiConfig.task, set: row });
    }
    await audit(d, {
      userId: me(req).id,
      action: 'config_change',
      objectType: 'ai_config',
      objectId: '*',
      after: b.ai,
      ...ctx(req),
    });
    return { ok: true };
  });

  app.get('/api/admin/audit', { config: { action: 'admin.audit' } }, async (req) => {
    const q = req.query as { from?: string; to?: string; before?: string };
    const cond = [];
    if (q.from && DAY.test(q.from)) cond.push(gte(auditLog.at, new Date(`${q.from}T00:00:00+07:00`)));
    if (q.to && DAY.test(q.to)) cond.push(lte(auditLog.at, new Date(`${q.to}T23:59:59+07:00`)));
    if (q.before && /^\d+$/.test(q.before)) cond.push(lt(auditLog.id, Number(q.before)));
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
}
