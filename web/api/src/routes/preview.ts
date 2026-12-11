// Xem trước (MOD-WEB-30 phía api; FR-WEB-16, 18…20; PSC-WEB-14; EP-WEB-32, 39 dạng CR-14). T-0079.
// - GET /api/games/:id/preview: bản build mới nhất + đường dẫn player cùng engineVersion (FR-WEB-16).
// - GET /api/objects/builds/:gameId/:buildId/*: tệp gói build, cookie + game.play_preview (thay forward_auth Caddy).
// - POST /api/games/:id/preview-token → token HMAC 24 giờ; GET /m/:token mở player trên điện thoại (FR-WEB-19);
//   GET /api/preview/:token/* đọc gói bằng token trong đường dẫn; POST /api/preview/:token/perf lưu perf_samples.
// - GET /engine/*: player Unity (public/engine/<semver>/), kèm COOP/COEP/CORP (ADR-038).
import { createHmac, timingSafeEqual } from 'node:crypto';

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { AppError } from '@gamestudio/web-shared';

import { perfSamples } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import { authorizeGame } from '../http/guards.js';
import type { GameRow, SessionUser } from '../http/types.js';
import { latestBuild } from '../services/jobs.js';

const TTL_MS = 24 * 3600_000;
// T-0098: cho '@' như khoá ObjectStore (đường asset của packager: placement/assets/<id>@<n>/collider.json).
const SEG = /^[A-Za-z0-9._@-]+$/;
const TYPES: Record<string, string> = {
  json: 'application/json',
  js: 'application/javascript',
  wasm: 'application/wasm',
  data: 'application/octet-stream',
  glb: 'model/gltf-binary',
  ktx2: 'image/ktx2',
  png: 'image/png',
  jpg: 'image/jpeg',
  m4a: 'audio/mp4',
  html: 'text/html; charset=utf-8',
  css: 'text/css',
  bin: 'application/octet-stream',
};

export interface PreviewClaims {
  g: string;
  b: string;
  exp: number;
}

const b64 = (s: string) => Buffer.from(s).toString('base64url');

export function signPreview(secret: string, c: PreviewClaims): string {
  const body = b64(JSON.stringify(c));
  return `${body}.${createHmac('sha256', secret).update(`preview.${body}`).digest('base64url')}`;
}

export function verifyPreview(secret: string, token: string, now: number): PreviewClaims | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const want = createHmac('sha256', secret).update(`preview.${body}`).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as PreviewClaims;
    return typeof c.g === 'string' && typeof c.b === 'string' && typeof c.exp === 'number' && c.exp > now ? c : null;
  } catch {
    return null;
  }
}

/** Gửi một tệp của kho; tệp *.br/*.gz giữ nén, khai content-encoding. Đường dẫn con kiểm từng đoạn. */
export async function sendObject(d: AppDeps, reply: FastifyReply, base: string, rest: string): Promise<FastifyReply> {
  const parts = rest.split('/').filter(Boolean);
  if (parts.length === 0 || parts.length > 12 || !parts.every((p) => SEG.test(p) && p !== '..' && p !== '.'))
    throw new AppError('ERR-GEN-404');
  const key = `${base}/${parts.join('/')}`;
  const size = await d.objects.size(key);
  if (size === null) throw new AppError('ERR-GEN-404');
  let name = parts.at(-1) ?? '';
  for (const [ext, enc] of [
    ['.br', 'br'],
    ['.gz', 'gzip'],
  ] as const)
    if (name.endsWith(ext)) {
      reply.header('content-encoding', enc);
      name = name.slice(0, -ext.length);
    }
  const ext = name.split('.').at(-1) ?? '';
  reply
    .header('content-type', TYPES[ext] ?? 'application/octet-stream')
    .header('content-length', String(size))
    .header('cross-origin-resource-policy', 'same-origin')
    .header('cache-control', base.startsWith('public/') ? 'public, max-age=3600' : 'private, max-age=60');
  return reply.send(d.objects.stream(key));
}

export function previewRoutes(app: FastifyInstance, d: AppDeps): void {
  const me = (req: FastifyRequest) => req.user as SessionUser;
  const G = { gameParam: 'id' } as const;
  const engineVer = () => d.config.engineVersion ?? '0.1.0';
  const secret = () => {
    const s = d.config.previewSecret;
    if (!s || s.length < 32) throw new AppError('ERR-GEN-500', { requestId: 'preview-secret' });
    return s;
  };

  app.get('/api/games/:id/preview', { config: { action: 'game.play_preview', ...G } }, async (req) => {
    const g = req.game as GameRow;
    const b = await latestBuild(d.db, g.id);
    return {
      engine: { version: engineVer(), playerUrl: `/engine/${engineVer()}/index.html` },
      build: b
        ? {
            buildId: b.id,
            at: b.finishedAt?.toISOString() ?? null,
            dataVersion: b.dataVersion,
            manifestUrl: `/api/objects/builds/${g.id}/${b.id}/manifest.json`,
          }
        : null,
    };
  });

  app.get('/api/objects/builds/:gameId/:buildId/*', { config: { action: 'authenticated' } }, async (req, reply) => {
    const p = req.params as { gameId: string; buildId: string; '*': string };
    if (!SEG.test(p.gameId) || !SEG.test(p.buildId)) throw new AppError('ERR-GEN-404');
    await authorizeGame(d, me(req), p.gameId, 'game.play_preview');
    return sendObject(d, reply, `private/builds/${p.gameId}/${p.buildId}`, p['*']);
  });

  app.post('/api/games/:id/preview-token', { config: { action: 'game.play_preview', ...G } }, async (req) => {
    const g = req.game as GameRow;
    const b = await latestBuild(d.db, g.id);
    if (!b) throw new AppError('ERR-GEN-400', { chiTiet: 'chưa có bản build' });
    const exp = d.now() + TTL_MS;
    const token = signPreview(secret(), { g: g.id, b: b.id, exp });
    return { url: `${d.config.publicOrigin}/m/${token}`, expiresAt: new Date(exp).toISOString() };
  });

  const claims = (req: FastifyRequest) => {
    const c = verifyPreview(secret(), (req.params as { token: string }).token, d.now());
    if (!c) throw new AppError('ERR-WEB-09');
    return c;
  };
  app.get('/m/:token', { config: { action: 'public' } }, async (req, reply) => {
    claims(req);
    const t = (req.params as { token: string }).token;
    const q = new URLSearchParams({
      manifest: `/api/preview/${t}/manifest.json`,
      mode: 'preview',
      perf: '1',
      perfpost: `/api/preview/${t}/perf`,
    });
    return reply.redirect(`/engine/${engineVer()}/index.html?${q.toString()}`, 302);
  });
  // T-0098: player tải ~300 tệp mỗi lần mở → nhóm 'read' như /play, /engine (nhóm mặc định 30/phút → 429).
  app.get('/api/preview/:token/*', { config: { action: 'public', rate: 'read' } }, async (req, reply) => {
    const c = claims(req);
    return sendObject(d, reply, `private/builds/${c.g}/${c.b}`, (req.params as { '*': string })['*']);
  });
  app.post('/api/preview/:token/perf', { config: { action: 'public', rate: 'public' } }, async (req, reply) => {
    const c = claims(req);
    const raw = JSON.stringify(req.body ?? null);
    if (raw.length > 64 * 1024 || typeof req.body !== 'object' || req.body === null)
      throw new AppError('ERR-GEN-400', { chiTiet: 'số đo ≤ 64 KB' });
    await d.db
      .insert(perfSamples)
      .values({ id: d.newId(), gameId: c.g, buildId: c.b, sample: req.body, at: new Date(d.now()) });
    return reply.code(204).send();
  });

  app.get('/engine/*', { config: { action: 'public', rate: 'read' } }, async (req, reply) =>
    sendObject(d, reply, 'public/engine', (req.params as { '*': string })['*']),
  );
}
