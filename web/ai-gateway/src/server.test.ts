// ai-gateway (FR-WEB-42, 43; PSC-WEB-12; ADR-035): token dịch vụ, chỉ báo có/không khoá, giới hạn tần suất theo rpm,
// ghi usage_records, lỗi nhà cung cấp đã lọc, không có route Claude. CSDL: PGlite + migration của web/api.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildGateway, type Sql } from './server.js';

const MIG = join(import.meta.dirname, '../../api/drizzle');
let pg: PGlite;
let t = Date.UTC(2026, 11, 9);
let n = 0;
const calls: { url: string; headers: Record<string, string> }[] = [];

const fakeFetch = ((url: string, init: RequestInit) => {
  calls.push({ url, headers: init.headers as Record<string, string> });
  if (url.includes('generativelanguage'))
    return Promise.resolve(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'iVBOR' } }] } }],
        }),
      ),
    );
  if (url.includes('sound-generation')) return Promise.resolve(new Response(new Uint8Array([1, 2, 3])));
  return Promise.resolve(new Response('{"detail":"tài khoản x"}', { status: 401 }));
}) as typeof fetch;

beforeEach(async () => {
  pg = new PGlite();
  for (const f of readdirSync(MIG)
    .filter((x) => x.endsWith('.sql'))
    .sort())
    for (const stmt of readFileSync(join(MIG, f), 'utf8').split('--> statement-breakpoint')) await pg.exec(stmt);
  await pg.query(
    `insert into ai_config (task, provider, model, price_unit, rpm) values ('image','gemini','gemini-img','0.04',2),('audio','elevenlabs','sfx','0.001',10),('voice','elevenlabs','tts','0.001',10)`,
  );
  calls.length = 0;
});
afterEach(async () => pg.close());

async function gw(keys = { gemini: 'k-gem', elevenlabs: 'k-el' }) {
  return buildGateway({
    sql: pg as unknown as Sql,
    keys,
    tokens: ['tok-api'],
    fetch: fakeFetch,
    now: () => t,
    newId: () => `u${++n}`,
  });
}
const H = { authorization: 'Bearer tok-api' };

describe('ai-gateway', () => {
  it('token sai → 401; configured chỉ trả có/không', async () => {
    const app = await gw({ gemini: 'k-gem' } as never);
    expect((await app.inject({ method: 'GET', url: '/internal/configured' })).statusCode).toBe(401);
    const r = await app.inject({ method: 'GET', url: '/internal/configured', headers: H });
    expect(r.json()).toEqual({ gemini: true, elevenlabs: false });
    expect(r.body).not.toContain('k-gem');
  });

  it('ảnh: gọi Gemini với khoá ở header, ghi usage; quá rpm → 429 Retry-After', async () => {
    const app = await gw();
    const body = { task: 'image', userId: 'u1', gameId: 'g1', prompt: 'cái giỏ tre' };
    const r = await app.inject({ method: 'POST', url: '/internal/image', headers: H, payload: body });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ images: [{ mime: 'image/png' }], costUsd: 0.04 });
    expect(calls[0]?.headers['x-goog-api-key']).toBe('k-gem');
    expect(calls[0]?.url).not.toContain('k-gem');
    await app.inject({ method: 'POST', url: '/internal/image', headers: H, payload: body });
    const third = await app.inject({ method: 'POST', url: '/internal/image', headers: H, payload: body });
    expect(third.statusCode).toBe(429);
    expect(Number(third.headers['retry-after'])).toBeGreaterThan(0);
    t += 60_000;
    expect((await app.inject({ method: 'POST', url: '/internal/image', headers: H, payload: body })).statusCode).toBe(
      200,
    );
    const u = await pg.query<{ service: string; self_paid: boolean }>('select service, self_paid from usage_records');
    expect(u.rows).toHaveLength(3);
    expect(u.rows.every((x) => x.service === 'gemini' && !x.self_paid)).toBe(true);
  });

  it('âm thanh: audio/mpeg + x-cost-usd; lỗi nhà cung cấp → 502 không chép thân', async () => {
    const app = await gw();
    const r = await app.inject({
      method: 'POST',
      url: '/internal/audio',
      headers: H,
      payload: { task: 'audio', prompt: 'sóng biển' },
    });
    expect(r.headers['content-type']).toBe('audio/mpeg');
    expect(r.headers['x-cost-usd']).toBe('0.001000');
    const bad = await app.inject({
      method: 'POST',
      url: '/internal/audio',
      headers: H,
      payload: { task: 'voice', text: 'xin chào', voiceId: 'v1' },
    });
    expect(bad.statusCode).toBe(502);
    expect(bad.body).not.toContain('tài khoản');
  });

  it('AC-08-07: vượt hạn mức AI/ngày → 429 ERR-WEB-05, kiểm toán quota_block, thông báo người dùng + quản trị', async () => {
    await pg.query(`insert into users (id, email, role) values ('ad1', 'ad@x', 'admin')`);
    await pg.query(`insert into quotas (user_id, ai_usd_per_day) values ('u9', '0.09')`);
    const app = await gw();
    const call = () =>
      app.inject({
        method: 'POST',
        url: '/internal/image',
        headers: H,
        payload: { task: 'image', userId: 'u9', prompt: 'x' },
      });
    for (let i = 0; i < 3; i++) {
      expect((await call()).statusCode).toBe(200);
      t += 60_000;
    }
    const warn = await pg.query<{ kind: string }>(`select kind from notifications where user_id = 'u9'`);
    expect(warn.rows.map((x) => x.kind)).toEqual(['quota_warn']);
    const blocked = await call();
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe('ERR-WEB-05');
    t += 60_000;
    expect((await call()).statusCode).toBe(429);
    const a = await pg.query(`select 1 from audit_log where action = 'quota_block' and object_id = 'u9'`);
    expect(a.rows).toHaveLength(1);
    const n = await pg.query<{ user_id: string }>(
      `select user_id from notifications where kind = 'quota_block' order by user_id`,
    );
    expect(n.rows.map((x) => x.user_id)).toEqual(['ad1', 'u9']);
    expect((await pg.query(`select 1 from usage_records where user_id = 'u9'`)).rows).toHaveLength(3);
  });

  it('thiếu khoá → 503; không có route Claude/hội thoại', async () => {
    const app = await gw({} as never);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/internal/image',
          headers: H,
          payload: { task: 'image', prompt: 'x' },
        })
      ).statusCode,
    ).toBe(503);
    expect((await app.inject({ method: 'POST', url: '/internal/llm', headers: H, payload: {} })).statusCode).toBe(404);
  });
});
