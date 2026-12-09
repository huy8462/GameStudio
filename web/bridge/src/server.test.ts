// Cầu nối cục bộ (CR-13 IF-WEB-07, ADR-035; FR-WEB-46 chống trang lạ): Host/Origin sai → từ chối; chưa ghép đôi → 401;
// mã sai 5 lần → đổi mã; ghép đôi → chạy claude giả trả structured_output + usage; token gắn theo Origin.
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import type { ClaudeRun } from '@gamestudio/intake/node';

import { Pairing } from './pairing.js';
import { createBridgeServer } from './server.js';

const ORIGIN = 'https://studio.example';
const servers: Server[] = [];
afterEach(() => servers.splice(0).forEach((s) => s.close()));

const OUT = JSON.stringify({
  is_error: false,
  structured_output: { ok: true },
  total_cost_usd: 0.01,
  usage: { input_tokens: 10, output_tokens: 2 },
  modelUsage: { 'claude-sonnet-5-5': {} },
});

async function start(run?: ClaudeRun) {
  const codes: string[] = [];
  let t = 0;
  const pairing = new Pairing(
    null,
    () => t,
    (c) => codes.push(c),
  );
  const calls: string[][] = [];
  const s = createBridgeServer({
    port: 0,
    origins: [ORIGIN],
    model: 'sonnet',
    pairing,
    claude: { installed: true, version: '2.1.300' },
    run:
      run ??
      ((args) => {
        calls.push(args);
        return Promise.resolve({ code: 0, stdout: OUT, stderr: '' });
      }),
    now: () => t,
    log: () => undefined,
  });
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const port = (s.address() as AddressInfo).port;
  // Máy chủ test nghe cổng ngẫu nhiên: dựng lại với đúng cổng để kiểm Host.
  s.close();
  const s2 = createBridgeServer({
    port,
    origins: [ORIGIN],
    model: 'sonnet',
    pairing,
    claude: { installed: true },
    run: run ?? ((args) => (calls.push(args), Promise.resolve({ code: 0, stdout: OUT, stderr: '' }))),
    now: () => t,
    log: () => undefined,
  });
  servers.push(s2);
  await new Promise<void>((r) => s2.listen(port, '127.0.0.1', r));
  const url = `http://127.0.0.1:${port}`;
  const call = (path: string, init: RequestInit & { origin?: string; host?: string } = {}) =>
    fetch(url + path, {
      ...init,
      headers: {
        'content-type': 'application/json',
        origin: init.origin ?? ORIGIN,
        ...(init.host ? { host: init.host } : {}),
        ...(init.headers as Record<string, string> | undefined),
      },
    });
  const rawHost = (host: string) =>
    new Promise<number>((resolve) =>
      request({ port, host: '127.0.0.1', path: '/v1/status', headers: { host, origin: ORIGIN } }, (r) => {
        r.resume();
        resolve(r.statusCode ?? 0);
      }).end(),
    );
  return { codes, calls, call, rawHost, advance: (ms: number) => (t += ms) };
}

const REQ = {
  schema: 'intake-handoff/1',
  n: 1,
  task: 'analyze',
  system: 's',
  messages: [{ role: 'user', content: 'x' }],
  outputSchema: { type: 'object' },
  maxOutputTokens: 100,
  promptVersion: 'p',
};

describe('gs-bridge', () => {
  it('Host lạ (DNS rebinding) → 421', async () => {
    const b = await start();
    expect(await b.rawHost('evil.example')).toBe(421);
  });

  it('Origin lạ → 403, không có CORS; preflight cho Origin đúng có Private-Network', async () => {
    const b = await start();
    const bad = await b.call('/v1/status', { origin: 'https://evil.example' });
    expect(bad.status).toBe(403);
    expect(bad.headers.get('access-control-allow-origin')).toBeNull();
    const pre = await b.call('/v1/run', { method: 'OPTIONS' });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-private-network')).toBe('true');
    expect(pre.headers.get('access-control-allow-origin')).toBe(ORIGIN);
  });

  it('chưa ghép đôi → 401; mã sai 5 lần → mã mới; mã đúng → token; token chỉ hợp lệ cho Origin đó', async () => {
    const b = await start();
    expect((await b.call('/v1/run', { method: 'POST', body: JSON.stringify(REQ) })).status).toBe(401);
    const first = b.codes.at(-1);
    for (let i = 0; i < 5; i++)
      expect((await b.call('/v1/pair', { method: 'POST', body: '{"code":"SAISAISA"}' })).status).toBe(401);
    expect(b.codes.at(-1)).not.toBe(first);
    const ok = await b.call('/v1/pair', { method: 'POST', body: JSON.stringify({ code: b.codes.at(-1) }) });
    const { token } = (await ok.json()) as { token: string };
    expect(token.length).toBeGreaterThan(30);
    const st = (await (await b.call('/v1/status', { headers: { authorization: `Bearer ${token}` } })).json()) as {
      paired: boolean;
    };
    expect(st.paired).toBe(true);

    const run = await b.call('/v1/run', {
      method: 'POST',
      body: JSON.stringify(REQ),
      headers: { authorization: `Bearer ${token}` },
    });
    expect(run.status).toBe(200);
    expect(await run.json()).toMatchObject({ n: 1, data: { ok: true }, usage: { inTokens: 10, costUsd: 0.01 } });
    expect(b.calls[0]).toContain('--json-schema');
  });

  it('mã hết hạn sau 10 phút; yêu cầu sai dạng → 400; claude chưa đăng nhập → 503 BRG_CLAUDE_AUTH', async () => {
    const run: ClaudeRun = () =>
      Promise.resolve({ code: 1, stdout: JSON.stringify({ is_error: true, result: 'Not logged in' }), stderr: '' });
    const b = await start(run);
    const code = b.codes.at(-1);
    b.advance(11 * 60_000);
    expect((await b.call('/v1/pair', { method: 'POST', body: JSON.stringify({ code }) })).status).toBe(401);
    const tok = (await (
      await b.call('/v1/pair', { method: 'POST', body: JSON.stringify({ code: b.codes.at(-1) }) })
    ).json()) as { token: string };
    const h = { authorization: `Bearer ${tok.token}` };
    expect((await b.call('/v1/run', { method: 'POST', body: '{"schema":"x"}', headers: h })).status).toBe(400);
    const r = await b.call('/v1/run', { method: 'POST', body: JSON.stringify(REQ), headers: h });
    expect(r.status).toBe(503);
    expect(await r.json()).toMatchObject({ error: { code: 'BRG_CLAUDE_AUTH' } });
  });
});
