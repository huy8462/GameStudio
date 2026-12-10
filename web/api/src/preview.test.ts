// T-0079: xem trước (FR-WEB-16, 19): build mới nhất, tệp gói theo quyền, token điện thoại 24 giờ, số đo, player công khai.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { jobs, perfSamples } from './db/schema.js';
import { signPreview, verifyPreview } from './routes/preview.js';
import { createGame } from './services/games.js';
import { seedUser, startTestApp, type TestApp } from './test-helpers.js';

let t: TestApp;
let chu: { id: string; cookie: string };
let ngoai: { id: string; cookie: string };

beforeAll(async () => {
  t = await startTestApp();
  chu = await seedUser(t, 'chu@x.vn', 'creator');
  ngoai = await seedUser(t, 'ngoai@x.vn', 'creator');
  await t.d.db.transaction(async (tx) => {
    await createGame(tx as never, t.d, chu.id, {
      id: 'g1',
      name: 'G1',
      data: { 'game.json': {} },
      source: 'import',
      summary: '',
    });
  });
  await t.d.objects.put('private/builds/g1/b1/manifest.json', '{"schema":"manifest/1"}');
  await t.d.objects.put('private/builds/g1/b1/z/core.glb.br', Buffer.from([1, 2, 3]));
  await t.d.objects.put('public/engine/0.1.0/index.html', '<!DOCTYPE html>');
  const now = new Date(t.clock.t);
  await t.d.db.insert(jobs).values({
    id: 'b1',
    gameId: 'g1',
    type: 'build',
    status: 'Xong',
    result: 'ok',
    requestedBy: chu.id,
    dataVersion: 1,
    dataHash: 'h',
    snapshotRef: 's',
    outputRef: 'private/builds/g1/b1',
    startedAt: now,
    finishedAt: now,
  });
});
afterAll(async () => t.close());

describe('xem trước', () => {
  it('thông tin xem trước: bản build mới nhất + player cùng engineVersion', async () => {
    const r = (await t.req('GET', '/api/games/g1/preview', chu.cookie)).json() as {
      engine: { playerUrl: string };
      build: { buildId: string; manifestUrl: string };
    };
    expect(r.engine.playerUrl).toBe('/engine/0.1.0/index.html');
    expect(r.build).toMatchObject({ buildId: 'b1', manifestUrl: '/api/objects/builds/g1/b1/manifest.json' });
    expect((await t.req('GET', '/api/games/g1/preview', ngoai.cookie)).status).toBe(404);
  });

  it('tệp gói: cần quyền; .br khai content-encoding; chặn đi ngược thư mục', async () => {
    const ok = await t.req('GET', '/api/objects/builds/g1/b1/manifest.json', chu.cookie);
    expect(ok.status).toBe(200);
    expect(ok.headers['cross-origin-embedder-policy']).toBe('require-corp');
    const br = await t.req('GET', '/api/objects/builds/g1/b1/z/core.glb.br', chu.cookie);
    expect(br.headers['content-encoding']).toBe('br');
    expect(br.headers['content-type']).toBe('model/gltf-binary');
    expect((await t.req('GET', '/api/objects/builds/g1/b1/manifest.json', ngoai.cookie)).status).toBe(404);
    expect((await t.req('GET', '/api/objects/builds/g1/b1/..%2F..%2Fdata', chu.cookie)).status).toBe(404);
    expect((await t.req('GET', '/api/objects/builds/g1/b1/manifest.json')).status).toBe(401);
  });

  it('token điện thoại: /m/ chuyển tới player có perfpost; đọc gói bằng token; gửi số đo; hết hạn → 410', async () => {
    const r = (await t.req('POST', '/api/games/g1/preview-token', chu.cookie, {})).json() as { url: string };
    const token = r.url.split('/m/')[1] ?? '';
    const m = await t.req('GET', `/m/${token}`);
    expect(m.status).toBe(302);
    expect(String(m.headers['location'])).toContain(`perfpost=%2Fapi%2Fpreview%2F${encodeURIComponent(token)}%2Fperf`);
    expect((await t.req('GET', `/api/preview/${token}/manifest.json`)).status).toBe(200);
    // T-0098: player tải hàng trăm tệp mỗi lần mở: nhóm rate 'read', không 429 sau 40 lượt; token dài không 414.
    for (let i = 0; i < 40; i++) expect((await t.req('GET', `/api/preview/${token}/manifest.json`)).status).toBe(200);
    expect((await t.req('GET', `/m/${'a'.repeat(150)}`)).status).not.toBe(414);
    expect(
      (
        await t.req('POST', `/api/preview/${token}/perf`, undefined, {
          schema: 'perf-sample/player-1',
          fps: { avg: 30 },
        })
      ).status,
    ).toBe(204);
    expect(await t.d.db.select().from(perfSamples)).toHaveLength(1);
    expect((await t.req('GET', `/api/preview/${token}x/manifest.json`)).status).toBe(410);
    t.clock.t += 25 * 3600_000;
    expect((await t.req('GET', `/api/preview/${token}/manifest.json`)).status).toBe(410);
  });

  it('ký/kiểm token: sai chữ ký hoặc hết hạn → null', () => {
    const s = 'k'.repeat(32);
    const tok = signPreview(s, { g: 'g', b: 'b', exp: 1000 });
    expect(verifyPreview(s, tok, 999)).toEqual({ g: 'g', b: 'b', exp: 1000 });
    expect(verifyPreview(s, tok, 1000)).toBeNull();
    expect(verifyPreview('x'.repeat(32), tok, 0)).toBeNull();
  });

  it('player công khai ở /engine/', async () => {
    const r = await t.req('GET', '/engine/0.1.0/index.html');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('text/html');
  });
});
