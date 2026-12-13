// Dựng Fastify (MOD-WEB-05; DDD-08 §3.1 thứ tự: request-id → lỗi → header phụ → giới hạn → CSRF → xác thực → quyền).
// Khởi động thất bại nếu route thiếu config.action (PSC-WEB-02). Log JSON một dòng, không ghi cookie/khoá/nội dung chat.
import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';

import { AppError, formatMessage, type ApiError } from '@gamestudio/web-shared';

import type { AppDeps } from './deps.js';
import { guards } from './http/guards.js';
import './http/types.js';
import { adminRoutes } from './routes/admin.js';
import { adminOpsRoutes } from './routes/admin-ops.js';
import { Latency } from './services/metrics.js';
import { authRoutes } from './routes/auth.js';
import { editorRoutes } from './routes/editor.js';
import { gameRoutes } from './routes/games.js';
import { previewRoutes } from './routes/preview.js';
import { jobRoutes } from './routes/jobs.js';
import { libraryRoutes } from './routes/library.js';
import { publishRoutes } from './routes/publish.js';
import { versionRoutes } from './routes/versions.js';

export async function buildApp(d: AppDeps, opts: { logger?: boolean } = {}): Promise<FastifyInstance> {
  const app = Fastify({
    // T-0098: token xem trước trên điện thoại /m/<token> dài ~150 ký tự (mặc định Fastify 100 → 414).
    maxParamLength: 512,
    logger: opts.logger
      ? { redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'] }
      : false,
    genReqId: () => d.newId(),
    bodyLimit: 1024 * 1024,
    trustProxy: true,
  });
  await app.register(cookie);

  app.addHook('onRoute', (r) => {
    if (!r.config?.action) throw new Error(`route ${r.method} ${r.url} thiếu config.action (PSC-WEB-02)`);
  });
  app.addHook('onRequest', async (req, reply) => {
    reply.header('x-request-id', req.id);
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'same-origin');
    reply.header('cache-control', 'no-store');
    // ADR-038: player Unity đa luồng cần cô lập nguồn gốc ở mọi trang cùng nguồn (Studio, khung xem trước, /m/).
    reply.header('cross-origin-opener-policy', 'same-origin');
    reply.header('cross-origin-embedder-policy', 'require-corp');
  });
  app.addHook('preHandler', guards(d));
  const lat = new Latency();
  app.addHook('onResponse', async (req, reply) => {
    if (req.url.startsWith('/api/') && !req.url.includes('/events')) lat.record(d.now(), reply.elapsedTime);
  });

  app.setErrorHandler((e, req, reply) => {
    const send = (code: AppError['code'], http: number, params: Record<string, unknown> = {}, field?: string) => {
      const body: ApiError = {
        error: {
          code,
          message: formatMessage(code, params),
          ...(Object.keys(params).length ? { params } : {}),
          ...(field ? { field } : {}),
          requestId: req.id,
        },
      };
      return reply.code(http).send(body);
    };
    if (e instanceof AppError) {
      if (e.code === 'ERR-GEN-429') reply.header('retry-after', String(e.params['giay'] ?? 1));
      return send(e.code, e.http, e.params, e.field);
    }
    const fe = e as { statusCode?: number; message?: string };
    if (fe.statusCode === 413) return send('ERR-WEB-12', 413);
    if (fe.statusCode && fe.statusCode >= 400 && fe.statusCode < 500)
      return send('ERR-GEN-400', 400, { chiTiet: (fe.message ?? '').slice(0, 200) });
    d.log.error({ err: fe.message, requestId: req.id, route: req.routeOptions.url }, 'lỗi không lường');
    return send('ERR-GEN-500', 500, { requestId: req.id });
  });
  app.setNotFoundHandler({}, (_req, reply) =>
    reply.code(404).send({ error: { code: 'ERR-GEN-404', message: formatMessage('ERR-GEN-404') } }),
  );

  app.get('/api/health', { config: { action: 'public' } }, async () => ({ ok: true }));
  authRoutes(app, d);
  adminRoutes(app, d);
  adminOpsRoutes(app, d, lat);
  gameRoutes(app, d);
  jobRoutes(app, d);
  versionRoutes(app, d);
  previewRoutes(app, d);
  editorRoutes(app, d);
  publishRoutes(app, d);
  libraryRoutes(app, d);
  return app;
}
