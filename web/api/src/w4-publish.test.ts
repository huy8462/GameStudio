// T-0089…T-0091: xuất bản (provenance ERR-WEB-10, job, xác nhận "chưa đạt"), link chơi thử (token một lần, hết hạn
// AC-08-06, thu hồi, moiNhat, chuyển link), trang chơi, kiểm duyệt (gỡ bản, thu hồi có lý do), chia sẻ, chuyển chủ.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { assets, notifications, publications } from './db/schema.js';
import { createGame } from './services/games.js';
import { seedUser, startTestApp, type TestApp } from './test-helpers.js';

let t: TestApp;
let chu: { id: string; cookie: string };
let sua: { id: string; cookie: string };
let ad: { id: string; cookie: string };
const PUB1 = '01KC0000000000000000000001';
const PUB2 = '01KC0000000000000000000002';

async function addPub(id: string, n: number, o: { notMet?: boolean; confirmed?: boolean } = {}) {
  await t.d.db.insert(publications).values({
    id,
    publicId: id,
    gameId: 'g1',
    n,
    jobId: `j${n}`,
    dataVersion: 1,
    publishJson: { engineVersion: '0.1.0' },
    notMet: o.notMet ?? false,
    confirmedAt: o.confirmed === false ? null : new Date(t.clock.t),
    createdBy: chu.id,
    createdAt: new Date(t.clock.t),
  });
  await t.d.objects.put(`public/play/${id}/manifest.json`, '{}');
}

beforeAll(async () => {
  t = await startTestApp();
  chu = await seedUser(t, 'chu@x.vn', 'creator');
  sua = await seedUser(t, 'sua@x.vn', 'creator');
  ad = await seedUser(t, 'ad@x.vn', 'admin');
  await t.d.db.transaction(async (tx) => {
    await createGame(tx as never, t.d, chu.id, {
      id: 'g1',
      name: 'G1',
      data: { 'game.json': { id: 'g1', tree: 'asset:cay@1' } },
      source: 'import',
      summary: '',
    });
  });
  expect(
    (await t.req('PUT', '/api/games/g1/members', chu.cookie, { members: [{ userId: sua.id, perm: 'sua' }] })).status,
  ).toBe(200);
});
afterAll(async () => t.close());

describe('xuất bản', () => {
  it('asset thiếu provenance → ERR-WEB-10 kèm danh sách; đủ → job publish 202 (FR-WEB-39)', async () => {
    const r = await t.req('POST', '/api/games/g1/publish', chu.cookie, {});
    expect(r.status).toBe(422);
    expect(r.json()).toMatchObject({ error: { code: 'ERR-WEB-10', params: { n: 1, list: ['asset:cay@1'] } } });
    await t.d.db.insert(assets).values({
      gameId: 'g1',
      assetId: 'cay',
      version: 1,
      name: 'Cây',
      kind: 'model',
      status: 'DaDuyet',
      source: { origin: 'generator', license: 'CC0', author: 'GameStudio' },
    });
    const ok = await t.req('POST', '/api/games/g1/publish', chu.cookie, {});
    expect(ok.status).toBe(202);
    const pv = (await t.req('GET', '/api/games/g1/publish/preview', chu.cookie)).json() as {
      missingProvenance: string[];
    };
    expect(pv.missingProvenance).toEqual([]);
  });

  it('chỉ chủ game xuất bản và quản lý link (FR-WEB-38)', async () => {
    expect((await t.req('POST', '/api/games/g1/publish', sua.cookie, {})).status).toBe(403);
    await addPub(PUB1, 1);
    expect((await t.req('POST', `/api/publications/${PUB1}/links`, sua.cookie, { ttlDays: 7 })).status).toBe(403);
  });

  it('bản "chưa đạt" cần xác nhận trước khi tạo link (FR-WEB-37)', async () => {
    await addPub(PUB2, 2, { notMet: true, confirmed: false });
    expect((await t.req('POST', `/api/publications/${PUB2}/links`, chu.cookie, { ttlDays: 7 })).status).toBe(400);
    const c = (await t.req('POST', `/api/publications/${PUB2}/confirm`, chu.cookie)).json() as { confirmed: boolean };
    expect(c.confirmed).toBe(true);
    const list = (await t.req('GET', '/api/games/g1/publications', sua.cookie)).json() as { items: { n: number }[] };
    expect(list.items.map((p) => p.n)).toEqual([2, 1]);
  });
});

describe('link chơi thử', () => {
  let token = '';
  let linkId = '';
  it('tạo link: url chỉ trả một lần, CSDL chỉ có hash; /p/ chuyển tới player với manifest bản cố định', async () => {
    const r = await t.req('POST', `/api/publications/${PUB1}/links`, chu.cookie, { ttlDays: 7 });
    expect(r.status).toBe(201);
    const l = r.json() as { id: string; url: string; tokenHint: string };
    token = l.url.split('/p/')[1] ?? '';
    linkId = l.id;
    expect(token).toHaveLength(22);
    expect(l.tokenHint).toBe(token.slice(-4));
    const list = (await t.req('GET', `/api/publications/${PUB1}/links`, chu.cookie)).json() as { items: object[] };
    expect(JSON.stringify(list)).not.toContain(token);
    const p = await t.req('GET', `/p/${token}`);
    expect(p.status).toBe(302);
    expect(String(p.headers['location'])).toContain(`manifest=%2Fplay%2F${PUB1}%2Fmanifest.json`);
    expect((await t.req('GET', `/play/${PUB1}/manifest.json`)).status).toBe(200);
    // T-0098: đường packager có '@' (placement/assets/<id>@<n>/) phục vụ được.
    await t.d.objects.put(`public/play/${PUB1}/zones/z1/placement/assets/khoi@2/collider.json`, '{}');
    expect((await t.req('GET', `/play/${PUB1}/zones/z1/placement/assets/khoi@2/collider.json`)).status).toBe(200);
    await t.d.objects.put(`public/play/${PUB1}/x.html`, '<script>alert(1)</script>');
    expect((await t.req('GET', `/play/${PUB1}/x.html`)).status).toBe(404); // NFR-WEB-09: không HTML cùng nguồn
  });

  it('AC-08-06: link hạn 7 ngày mở sau 8 ngày → 410 "Link không còn hiệu lực"', async () => {
    const t0 = t.clock.t;
    t.clock.t = t0 + 8 * 86_400_000;
    const r = await t.req('GET', `/p/${token}`);
    t.clock.t = t0;
    expect(r.status).toBe(410);
    expect(String(r.headers['content-type'])).toContain('text/html');
  });

  it('moiNhat mở bản mới nhất chưa gỡ và đạt; chuyển mọi link cố định sang bản 2 (FR-WEB-65)', async () => {
    const r = (
      await t.req('POST', `/api/publications/${PUB1}/links`, chu.cookie, {
        ttlDays: null,
        mode: 'moiNhat',
        requireLogin: true,
      })
    ).json() as { url: string };
    const tk = r.url.split('/p/')[1] ?? '';
    expect(String((await t.req('GET', `/p/${tk}`)).headers['location'])).toContain('#/login');
    const loc = String((await t.req('GET', `/p/${tk}`, chu.cookie)).headers['location']);
    expect(loc).toContain(PUB1); // bản 2 "chưa đạt" không vào moiNhat
    const rt = (await t.req('POST', '/api/games/g1/links/retarget', chu.cookie, { publicationId: PUB2 })).json() as {
      updated: number;
    };
    expect(rt.updated).toBe(1);
    expect(String((await t.req('GET', `/p/${token}`)).headers['location'])).toContain(PUB2);
  });

  it('thu hồi → 410; token sai dạng → 410', async () => {
    expect((await t.req('DELETE', `/api/links/${linkId}`, chu.cookie)).status).toBe(200);
    expect((await t.req('GET', `/p/${token}`)).status).toBe(410);
    expect((await t.req('GET', '/p/abc')).status).toBe(410);
  });
});

describe('kiểm duyệt, chia sẻ, chuyển chủ', () => {
  it('gỡ bản: lý do < 10 ký tự → 400; đủ → /play 410, link của bản bị thu hồi, chủ game nhận thông báo (FR-WEB-55)', async () => {
    const l = (await t.req('POST', `/api/publications/${PUB2}/links`, chu.cookie, { ttlDays: 30 })).json() as {
      url: string;
    };
    const tk = l.url.split('/p/')[1] ?? '';
    expect(
      (await t.req('POST', `/api/admin/publications/${PUB2}/takedown`, ad.cookie, { reason: 'ngắn' })).status,
    ).toBe(400);
    expect(
      (
        await t.req('POST', `/api/admin/publications/${PUB2}/takedown`, chu.cookie, {
          reason: 'vi phạm quy định nội dung',
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await t.req('POST', `/api/admin/publications/${PUB2}/takedown`, ad.cookie, {
          reason: 'vi phạm quy định nội dung',
        })
      ).status,
    ).toBe(200);
    expect((await t.req('GET', `/play/${PUB2}/manifest.json`)).status).toBe(410);
    expect((await t.req('GET', `/p/${tk}`)).status).toBe(410);
    const n = await t.d.db.select().from(notifications);
    expect(n.some((x) => x.userId === chu.id && x.kind === 'moderation')).toBe(true);
    const links = (await t.req('GET', '/api/admin/links?open=1', ad.cookie)).json() as {
      items: { publicationId: string }[];
    };
    expect(links.items.some((x) => x.publicationId === PUB2)).toBe(false);
  });

  it('chia sẻ: danh sách thành viên, tìm theo email, người được chia sẻ nhận thông báo; thu hồi có hiệu lực ngay (FR-WEB-35)', async () => {
    const m = (await t.req('GET', '/api/games/g1/members', sua.cookie)).json() as { items: { perm: string }[] };
    expect(m.items.map((x) => x.perm).sort()).toEqual(['chu', 'sua']);
    expect((await t.req('GET', '/api/users/lookup?email=SUA@x.vn', chu.cookie)).json()).toMatchObject({ id: sua.id });
    expect((await t.req('GET', '/api/users/lookup?email=khong@x.vn', chu.cookie)).status).toBe(404);
    const n = await t.d.db.select().from(notifications);
    expect(n.some((x) => x.userId === sua.id && x.kind === 'shared')).toBe(true);
    await t.req('PUT', '/api/games/g1/members', chu.cookie, { members: [{ userId: sua.id, perm: null }] });
    expect((await t.req('GET', '/api/games/g1', sua.cookie)).status).toBe(404);
  });

  it('chuyển chủ: chủ mới phải hoạt động, vai creator/admin; chủ cũ thành sua; ghi kiểm toán (FR-WEB-59)', async () => {
    const bad = await t.req('POST', '/api/admin/games/g1/transfer', ad.cookie, {
      newOwnerId: 'khong',
      reason: 'chuyển giao dự án',
    });
    expect(bad.status).toBe(400);
    const r = await t.req('POST', '/api/admin/games/g1/transfer', ad.cookie, {
      newOwnerId: sua.id,
      oldOwnerPerm: 'sua',
      reason: 'chuyển giao dự án',
    });
    expect(r.json()).toEqual({ ownerId: sua.id });
    expect(((await t.req('GET', '/api/games/g1', chu.cookie)).json() as { myPerm: string }).myPerm).toBe('sua');
    expect(((await t.req('GET', '/api/games/g1', sua.cookie)).json() as { myPerm: string }).myPerm).toBe('chu');
  });
});
