// T-0092, T-0093: kho asset chung (tìm, dùng lại bằng tham chiếu, Ngừng dùng, chặn xoá khi game khác dùng, quản trị lọc
// thiếu provenance) và nhập gói (tải theo phần, kiểm trước khi ghi, game mới nguồn import, asset thiếu provenance
// ChoDuyet, nhập vào game có sẵn: gameId khác → ERR-WEB-14, khớp → diff rồi xác nhận; brief suy ngược qua cầu nối).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { writeZip } from '@gamestudio/web-shared/node';

import { assets } from './db/schema.js';
import { createGame } from './services/games.js';
import { seedUser, startTestApp, type TestApp } from './test-helpers.js';

let t: TestApp;
let a: { id: string; cookie: string };
let b: { id: string; cookie: string };
let ad: { id: string; cookie: string };
const TPL = join(import.meta.dirname, '../../../games/_template/data');
const tpl = (f: string) => JSON.parse(readFileSync(join(TPL, f), 'utf8')) as Record<string, unknown>;

function pkg(gameId: string, o: { brief?: boolean; title?: string; engine?: boolean } = {}): Buffer {
  const files = ['world.json', 'budgets.json', 'palette.json'].map((f) => ({
    path: `data/${f}`,
    body: Buffer.from(JSON.stringify(tpl(f))),
  }));
  files.push({
    path: 'data/game.json',
    body: Buffer.from(JSON.stringify({ ...tpl('game.json'), id: gameId, title: o.title ?? 'Gói' })),
  });
  files.push({ path: 'assets/cay/1/cay.glb', body: Buffer.from([1, 2, 3]) });
  files.push({ path: 'assets/da/1/da.glb', body: Buffer.from([4]) });
  files.push({
    path: 'assets/da/1/da.glb.provenance.json',
    body: Buffer.from(JSON.stringify({ origin: 'polyhaven', license: 'CC0' })),
  });
  if (o.engine) {
    // Bố cục engine tự ghi (T-0096): assets/models/<id>/v<n>/*, provenance/<id>@<n>.json, registry.json; hash.txt PSC-INT-09.
    const j = (v: unknown) => Buffer.from(JSON.stringify(v));
    files.push(
      { path: 'assets/models/khoi/v2/lod0.glb', body: Buffer.from([7]) },
      { path: 'assets/models/khoi/v2/lod1.glb', body: Buffer.from([8]) },
      {
        path: 'assets/provenance/khoi@2.json',
        body: j({ schema: 'provenance/1', assetId: 'khoi', type: 'generator' }),
      },
      {
        path: 'assets/registry.json',
        body: j({ assets: [{ id: 'khoi', version: 2, kind: 'model', license: 'own' }] }),
      },
      { path: 'brief/v1/brief.json', body: Buffer.from('{"title":"Gói"}') },
      { path: 'brief/v1/game-brief.md', body: Buffer.from('# Gói') },
      { path: 'brief/v1/hash.txt', body: Buffer.from(`sha256:${'c'.repeat(64)}\n`) },
    );
  }
  if (o.brief)
    files.push(
      { path: 'brief/v1/brief.json', body: Buffer.from('{"title":"Gói"}') },
      { path: 'brief/v1/game-brief.md', body: Buffer.from('# Gói') },
    );
  return writeZip(files);
}

async function upload(cookie: string, zip: Buffer): Promise<string> {
  const u = (await t.req('POST', '/api/uploads', cookie)).json() as { id: string };
  const half = Math.ceil(zip.length / 2);
  for (const [k, part] of [zip.subarray(0, half), zip.subarray(half)].entries()) {
    const r = await t.app.inject({
      method: 'PUT',
      url: `/api/uploads/${u.id}/parts/${k}`,
      headers: {
        origin: 'http://localhost:5173',
        cookie: `gs_sid=${cookie}`,
        'content-type': 'application/octet-stream',
      },
      payload: part,
    });
    expect(r.statusCode).toBe(200);
  }
  expect(((await t.req('POST', `/api/uploads/${u.id}/complete`, cookie)).json() as { status: string }).status).toBe(
    'Xong',
  );
  return u.id;
}

beforeAll(async () => {
  t = await startTestApp();
  a = await seedUser(t, 'a@x.vn', 'creator');
  b = await seedUser(t, 'b@x.vn', 'creator');
  ad = await seedUser(t, 'ad@x.vn', 'admin');
  for (const [id, owner] of [
    ['ga', a.id],
    ['gb', b.id],
  ] as const)
    await t.d.db.transaction(async (tx) => {
      await createGame(tx as never, t.d, owner, {
        id,
        name: id,
        data: { 'game.json': { id } },
        source: 'import',
        summary: '',
      });
    });
  const row = (assetId: string, status: 'DaDuyet' | 'ChoDuyet', source: object, extra: object = {}) => ({
    gameId: 'ga',
    assetId,
    version: 1,
    name: assetId,
    kind: 'model',
    status,
    source,
    ...extra,
  });
  await t.d.db
    .insert(assets)
    .values([
      row(
        'cay-thong',
        'DaDuyet',
        { origin: 'generator', license: 'CC0' },
        { tags: ['khoi-vuong'], metrics: { triLod0: 800 } },
      ),
      row('nha-go', 'DaDuyet', { origin: 'polyhaven', license: 'CC0' }, { metrics: { triLod0: 5000 } }),
      row('da-thieu', 'ChoDuyet', {}),
    ]);
});
afterAll(async () => t.close());

describe('kho asset chung', () => {
  it('tìm DaDuyet của mọi game theo tag, ngân sách tri (FR-AST-36)', async () => {
    const all = (await t.req('GET', '/api/assets', b.cookie)).json() as { items: { assetId: string }[] };
    expect(all.items.map((i) => i.assetId)).toEqual(['cay-thong', 'nha-go']);
    const f = (await t.req('GET', '/api/assets?tag=khoi-vuong&maxTri=1000', b.cookie)).json() as { items: object[] };
    expect(f.items).toHaveLength(1);
  });

  it('game khác dùng bằng tham chiếu; không xoá được, chỉ Ngừng dùng; NgungDung ẩn khỏi tìm mặc định (FR-AST-37, 38)', async () => {
    const r = await t.req('POST', '/api/games/gb/assets/use', b.cookie, {
      ownerGameId: 'ga',
      assetId: 'nha-go',
      version: 1,
    });
    expect(r.json()).toEqual({ ref: 'asset:nha-go@1' });
    expect((await t.req('DELETE', '/api/assets/ga/nha-go/1', b.cookie)).status).toBe(403);
    expect((await t.req('DELETE', '/api/assets/ga/nha-go/1', a.cookie)).status).toBe(400);
    const dep = (await t.req('POST', '/api/assets/ga/nha-go/1/deprecate', a.cookie, {})).json() as {
      affectedGames: string[];
    };
    expect(dep).toMatchObject({ status: 'NgungDung', affectedGames: ['gb'] });
    const all = (await t.req('GET', '/api/assets', b.cookie)).json() as { items: { assetId: string }[] };
    expect(all.items.map((i) => i.assetId)).toEqual(['cay-thong']);
    expect((await t.req('DELETE', '/api/assets/ga/cay-thong/1', a.cookie)).status).toBe(200);
  });

  it('quản trị: lọc thiếu provenance, số game dùng (FR-WEB-57); người thường 403', async () => {
    const r = (await t.req('GET', '/api/admin/assets?missing=1', ad.cookie)).json() as { items: { assetId: string }[] };
    expect(r.items.map((i) => i.assetId)).toEqual(['da-thieu']);
    const dep = (await t.req('GET', '/api/admin/assets?status=NgungDung', ad.cookie)).json() as {
      items: { usedBy: number }[];
    };
    expect(dep.items[0]?.usedBy).toBe(1);
    expect((await t.req('GET', '/api/admin/assets', a.cookie)).status).toBe(403);
  });
});

describe('nhập gói', () => {
  it('kiểm trước khi ghi → game mới v1 nguồn import, asset thiếu provenance ChoDuyet, chưa có brief (FR-WEB-66, 67)', async () => {
    const up = await upload(a.cookie, pkg('goi-moi'));
    const v = (await t.req('POST', '/api/games/import/validate', a.cookie, { uploadId: up })).json() as {
      importToken: string;
      result: string;
      missingProvenance: string[];
    };
    expect(v).toMatchObject({ result: 'ok', gameId: 'goi-moi', gameIdExists: false, hasBrief: false });
    expect(v.missingProvenance).toEqual(['assets/cay/1/cay.glb']);
    const r = await t.req('POST', '/api/games/import', a.cookie, { importToken: v.importToken });
    expect(r.status).toBe(201);
    expect(r.json()).toMatchObject({ gameId: 'goi-moi', version: 1, briefStatus: 'ChuaCo', pendingAssets: 1 });
    const st = await t.d.db.select().from(assets);
    expect(
      st
        .filter((x) => x.gameId === 'goi-moi')
        .map((x) => `${x.assetId}:${x.status}`)
        .sort(),
    ).toEqual(['cay:ChoDuyet', 'da:DaDuyet']);
    expect((await t.req('POST', '/api/games/import', a.cookie, { importToken: v.importToken })).json()).toMatchObject({
      error: { code: 'ERR-WEB-14' },
    });
    const rev = (await t.req('POST', '/api/games/goi-moi/brief/reverse', a.cookie)).json() as { status: string };
    expect(rev.status).toBe('ChoCauNoi'); // brief nháp qua cầu nối Claude Code (ADR-035)
  });

  it('nhập vào game có sẵn: gameId khác → ERR-WEB-14; khớp → diff rồi xác nhận tạo phiên bản nguồn import (FR-WEB-69)', async () => {
    const wrong = await upload(a.cookie, pkg('khac'));
    const v1 = (
      await t.req('POST', '/api/games/import/validate', a.cookie, { uploadId: wrong, into: 'goi-moi' })
    ).json() as { importToken: string; result: string };
    expect(v1.result).toBe('chan');
    expect(
      (await t.req('POST', '/api/games/goi-moi/import', a.cookie, { importToken: v1.importToken })).json(),
    ).toMatchObject({ error: { code: 'ERR-WEB-14' } });
    const up = await upload(a.cookie, pkg('goi-moi', { title: 'Gói sửa', brief: true }));
    const v = (
      await t.req('POST', '/api/games/import/validate', a.cookie, { uploadId: up, into: 'goi-moi' })
    ).json() as { importToken: string; result: string };
    expect(v.result).toBe('ok');
    const d1 = (await t.req('POST', '/api/games/goi-moi/import', a.cookie, { importToken: v.importToken })).json() as {
      diff: { file: string }[];
    };
    expect(d1.diff.length).toBeGreaterThan(0);
    const d2 = (
      await t.req('POST', '/api/games/goi-moi/import', a.cookie, {
        importToken: v.importToken,
        baseVersion: 1,
        confirm: true,
      })
    ).json();
    expect(d2).toEqual({ version: 2 });
    expect((await t.req('POST', '/api/games/goi-moi/import', b.cookie, { importToken: v.importToken })).status).toBe(
      404,
    );
  });

  it('gói do engine dựng: provenance/<id>@<n>.json + registry đủ, hash.txt PSC-INT-09 → DaXacNhan (T-0096)', async () => {
    const up = await upload(a.cookie, pkg('goi-engine', { engine: true }));
    const v = (await t.req('POST', '/api/games/import/validate', a.cookie, { uploadId: up })).json() as {
      importToken: string;
      missingProvenance: string[];
      counts: { assets: number };
    };
    expect(v.missingProvenance).toEqual(['assets/cay/1/cay.glb']);
    expect(v.counts.assets).toBe(4); // cay, da, 2 tệp của khoi; registry/provenance không tính là asset
    const r = await t.req('POST', '/api/games/import', a.cookie, { importToken: v.importToken });
    expect(r.json()).toMatchObject({ gameId: 'goi-engine', briefStatus: 'DaXacNhan', pendingAssets: 1 });
    const st = (await t.d.db.select().from(assets)).filter((x) => x.gameId === 'goi-engine');
    expect(st.map((x) => `${x.assetId}@${x.version}:${x.status}:${x.kind}`).sort()).toEqual([
      'cay@1:ChoDuyet:glb',
      'da@1:DaDuyet:glb',
      'khoi@2:DaDuyet:model',
    ]);
    expect(await t.d.objects.size(`private/assets/goi-engine/khoi/2/lod1.glb`)).toBe(1);
    // T-0097: registry + provenance giữ lại cho worker dựng assets/ khi build.
    expect(await t.d.objects.size('private/assets/goi-engine/_meta/registry.json')).toBeGreaterThan(0);
    expect(await t.d.objects.size('private/assets/goi-engine/_meta/provenance/khoi@2.json')).toBeGreaterThan(0);
  });

  it('tệp tải lên sai: phần rỗng → ERR-WEB-12; zip hỏng → result chan', async () => {
    const u = (await t.req('POST', '/api/uploads', a.cookie)).json() as { id: string };
    expect((await t.req('POST', `/api/uploads/${u.id}/complete`, a.cookie)).status).toBe(413);
    const bad = await upload(a.cookie, Buffer.from('khong phai zip'));
    const v = (await t.req('POST', '/api/games/import/validate', a.cookie, { uploadId: bad })).json() as {
      result: string;
    };
    expect(v.result).toBe('chan');
    // NFR-WEB-09: tối đa 3 lượt tải dở mỗi người.
    await t.req('POST', '/api/uploads', a.cookie);
    await t.req('POST', '/api/uploads', a.cookie);
    expect((await t.req('POST', '/api/uploads', a.cookie)).status).toBe(429);
  });
});
