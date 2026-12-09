// ai-gateway (MOD-WEB-26, 28; EP-WEB-41, 42 + /internal/configured; FR-WEB-42, 43; PSC-WEB-12). Chỉ mạng nội bộ,
// xác thực token dịch vụ (timingSafeEqual). Giới hạn tần suất theo rate_buckets (khoá `ai:u:<user>:<task>`, cap = rpm),
// ghi usage_records. Không có route Claude (ADR-035) và không có hội thoại NPC khi chơi.
// W2: hạn mức chi phí AI/ngày (FR-WEB-06, 07; AC-08-07) trong quota.ts.
import { createHash, timingSafeEqual } from 'node:crypto';

import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';

import { elevenAudio, geminiImage, ProviderError, type Fetch, type Keys } from './providers.js';
import { checkAiQuota, vnDay } from './quota.js';

export interface Sql {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export interface GatewayDeps {
  sql: Sql;
  keys: Keys;
  /** Token dịch vụ được phép (api, worker, qa). */
  tokens: string[];
  fetch: Fetch;
  now: () => number;
  newId: () => string;
}

interface AiRow {
  task: string;
  provider: 'gemini' | 'elevenlabs';
  model: string;
  price_unit: string | null;
  rpm: number;
  enabled: boolean;
}

const h = (s: string): Buffer => createHash('sha256').update(s).digest();

export function tokenOk(header: string | undefined, tokens: readonly string[]): boolean {
  const got = /^Bearer (.+)$/.exec(header ?? '')?.[1];
  if (!got) return false;
  const g = h(got);
  return tokens.some((t) => t.length > 0 && timingSafeEqual(g, h(t)));
}

class GwError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

/** Token bucket trong CSDL (dùng chung giữa tiến trình): trả số giây cần chờ, 0 = cho qua. */
export async function takeToken(sql: Sql, key: string, rpm: number, now: number): Promise<number> {
  const refill = rpm / 60;
  const r = await sql.query<{ tokens: number }>(
    `insert into rate_buckets (key, tokens, updated_at) values ($1, $2 - 1, to_timestamp($3 / 1000.0))
     on conflict (key) do update set
       tokens = least($2, rate_buckets.tokens + extract(epoch from (to_timestamp($3 / 1000.0) - rate_buckets.updated_at)) * $4) - 1,
       updated_at = to_timestamp($3 / 1000.0)
     returning tokens`,
    [key, rpm, now, refill],
  );
  const tokens = Number(r.rows[0]?.tokens ?? 0);
  if (tokens >= 0) return 0;
  await sql.query(`update rate_buckets set tokens = tokens + 1 where key = $1`, [key]);
  return Math.ceil(-tokens / refill);
}

export async function buildGateway(d: GatewayDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 4 * 1024 * 1024 });

  app.addHook('onRequest', async (req) => {
    if (!tokenOk(req.headers.authorization, d.tokens)) throw new GwError(401, 'ERR-GW-01', 'token dịch vụ sai');
  });
  app.setErrorHandler((e, _req, reply) => {
    if (e instanceof GwError) {
      if (e.retryAfter) reply.header('retry-after', String(e.retryAfter));
      return reply.code(e.status).send({ error: { code: e.code, message: e.message } });
    }
    if (e instanceof ProviderError) return reply.code(502).send({ error: { code: 'ERR-GW-02', message: e.message } });
    return reply.code(500).send({ error: { code: 'ERR-GEN-500', message: 'lỗi cổng AI' } });
  });

  async function prepare(req: FastifyRequest, provider: AiRow['provider']) {
    const b = (req.body ?? {}) as { task?: unknown; userId?: unknown; gameId?: unknown };
    if (typeof b.task !== 'string') throw new GwError(400, 'ERR-GEN-400', 'thiếu task');
    const cfg = (await d.sql.query<AiRow>(`select * from ai_config where task = $1`, [b.task])).rows[0];
    if (!cfg || !cfg.enabled || cfg.provider !== provider) throw new GwError(400, 'ERR-GEN-400', 'task chưa cấu hình');
    const key = d.keys[provider];
    if (!key) throw new GwError(503, 'ERR-GW-03', `${provider} chưa cấu hình khoá`);
    const userId = typeof b.userId === 'string' ? b.userId : null;
    const gameId = typeof b.gameId === 'string' ? b.gameId : null;
    const wait = await takeToken(d.sql, `ai:u:${userId ?? '-'}:${cfg.task}`, cfg.rpm, d.now());
    if (wait > 0) throw new GwError(429, 'ERR-WEB-05', 'vượt tần suất', wait);
    if (userId && !(await checkAiQuota(d, userId)))
      throw new GwError(429, 'ERR-WEB-05', 'đã dùng hết hạn mức chi phí AI hôm nay');
    return { cfg, key, userId, gameId };
  }

  async function record(
    p: { cfg: AiRow; userId: string | null; gameId: string | null },
    units: number,
  ): Promise<{ id: string; cost: number }> {
    const id = d.newId();
    const cost = Number(p.cfg.price_unit ?? 0) * units;
    await d.sql.query(
      `insert into usage_records (id, at, day, user_id, game_id, task, service, model, units, cost_usd, self_paid)
       values ($1, to_timestamp($2 / 1000.0), $3, $4, $5, $6, $7, $8, $9, $10, false)`,
      [
        id,
        d.now(),
        vnDay(d.now()),
        p.userId,
        p.gameId,
        p.cfg.task,
        p.cfg.provider,
        p.cfg.model,
        units,
        cost.toFixed(6),
      ],
    );
    return { id, cost };
  }

  app.get('/internal/configured', async () => ({ gemini: !!d.keys.gemini, elevenlabs: !!d.keys.elevenlabs }));

  app.post('/internal/image', async (req) => {
    const p = await prepare(req, 'gemini');
    const prompt = (req.body as { prompt?: unknown }).prompt;
    if (typeof prompt !== 'string' || prompt.length > 8000) throw new GwError(400, 'ERR-GEN-400', 'prompt');
    const r = await geminiImage(d.fetch, p.key, p.cfg.model, prompt);
    const u = await record(p, r.images.length);
    return { images: r.images, usage: { units: r.images.length }, costUsd: u.cost, usageId: u.id };
  });

  app.post('/internal/audio', async (req, reply) => {
    const p = await prepare(req, 'elevenlabs');
    const b = req.body as { text?: unknown; voiceId?: unknown; prompt?: unknown; durationS?: unknown };
    const str = (v: unknown): string | undefined => (typeof v === 'string' && v.length <= 5000 ? v : undefined);
    const text = str(b.text);
    const voiceId = str(b.voiceId);
    const prompt = str(b.prompt);
    const audio = await elevenAudio(d.fetch, p.key, {
      model: p.cfg.model,
      ...(text ? { text } : {}),
      ...(voiceId ? { voiceId } : {}),
      ...(prompt ? { prompt } : {}),
      ...(typeof b.durationS === 'number' ? { durationS: Math.min(30, Math.max(0.5, b.durationS)) } : {}),
    });
    const units = text ? text.length : 1;
    const u = await record(p, units);
    reply.header('content-type', 'audio/mpeg').header('x-cost-usd', u.cost.toFixed(6)).header('x-usage-id', u.id);
    return reply.send(audio);
  });

  return app;
}
