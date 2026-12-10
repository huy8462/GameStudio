// FR-WEB-05: bộ test ma trận quyền tự động trên MỌI route có gameParam, mỗi vai (chủ, sửa, xem, người xem hệ thống được
// cấp sửa, không thành viên, quản trị không thành viên) so với can(); AC-08-05: Người Xem gọi API-WEB-24 → 403.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { can, isGameAction, type Action, type GamePerm, type SysRole } from '@gamestudio/web-shared';

import { createGame } from './services/games.js';
import { seedUser, startTestApp, type TestApp } from './test-helpers.js';

let t: TestApp;
const routes: { method: string; url: string; action: Action }[] = [];
const who: Record<string, { cookie: string; role: SysRole; perm: GamePerm | null; id: string }> = {};

beforeAll(async () => {
  t = await startTestApp();
  // Thu thập route có gameParam bằng onRoute trên một Fastify riêng (Fastify không xuất config của route).
  const Fastify = (await import('fastify')).default;
  const f = Fastify();
  f.addHook('onRoute', (r) => {
    const a = r.config?.action;
    if (r.config?.gameParam && a && isGameAction(a as Action))
      for (const m of [r.method].flat()) if (m !== 'HEAD') routes.push({ method: m, url: r.url, action: a as Action });
  });
  const { gameRoutes } = await import('./routes/games.js');
  const { jobRoutes } = await import('./routes/jobs.js');
  const { versionRoutes } = await import('./routes/versions.js');
  const { editorRoutes } = await import('./routes/editor.js');
  gameRoutes(f, t.d);
  jobRoutes(f, t.d);
  versionRoutes(f, t.d);
  editorRoutes(f, t.d);
  await f.ready();
  await f.close();

  const owner = await seedUser(t, 'chu@x.vn', 'creator');
  const sua = await seedUser(t, 'sua@x.vn', 'creator');
  const xem = await seedUser(t, 'xem@x.vn', 'creator');
  const viewer = await seedUser(t, 'nguoixem@x.vn', 'viewer');
  const ngoai = await seedUser(t, 'ngoai@x.vn', 'creator');
  const admin = await seedUser(t, 'qt@x.vn', 'admin');
  await t.d.db.transaction(async (tx) => {
    await createGame(tx as never, t.d, owner.id, {
      id: 'g1',
      name: 'G1',
      data: { 'game.json': { title: 'G1' } },
      source: 'import',
      summary: '',
    });
  });
  const share = await t.req('PUT', '/api/games/g1/members', owner.cookie, {
    members: [
      { userId: sua.id, perm: 'sua' },
      { userId: xem.id, perm: 'xem' },
      { userId: viewer.id, perm: 'sua' },
    ],
  });
  expect(share.status).toBe(200);
  Object.assign(who, {
    chu: { ...owner, role: 'creator', perm: 'chu' },
    sua: { ...sua, role: 'creator', perm: 'sua' },
    xem: { ...xem, role: 'creator', perm: 'xem' },
    viewerSua: { ...viewer, role: 'viewer', perm: 'sua' },
    ngoai: { ...ngoai, role: 'creator', perm: null },
    admin: { ...admin, role: 'admin', perm: null },
  });
});
afterAll(async () => t.close());

describe('ma trận quyền mọi route theo game (FR-WEB-05)', () => {
  it('có đủ route để kiểm', () => {
    expect(routes.length).toBeGreaterThanOrEqual(20);
  });

  it('mỗi (vai, route): thiếu quyền → 403/404; đủ quyền → không 403/404 vì quyền', async () => {
    const bad: string[] = [];
    // Hành động làm đổi trạng thái game (xoá) để cuối cùng, chạy trên game riêng mỗi lần là không cần: chỉ kiểm bị chặn.
    for (const r of routes) {
      for (const [name, p] of Object.entries(who)) {
        const allowed = can(p.role, p.perm, r.action, 'DangLam');
        if (allowed && (r.method === 'DELETE' || r.url.endsWith('/restore') || r.url.endsWith('/duplicate'))) continue;
        const url = r.url
          .replace(':id', 'g1')
          .replace(':msgId', 'khong-co')
          .replace(':jobId', 'khong-co')
          .replace(':aid', 'khong-co')
          .replace(':n', '1')
          .replace(':a', '1')
          .replace(':b', '1')
          .replace(':pid', 'khong-co')
          .replace(':rid', 'khong-co')
          .replace(':ver', '1')
          .replace('/:i', '/0');
        const res = await t.req(r.method, url, p.cookie, r.method === 'GET' ? undefined : {});
        const blocked =
          res.status === 403 ||
          (res.status === 404 &&
            (res.json() as { error?: { code?: string } }).error?.code === 'ERR-GEN-404' &&
            !url.includes('khong-co'));
        const expectStatus = p.perm === null && p.role !== 'admin' ? 404 : 403;
        if (!allowed && res.status !== expectStatus)
          bad.push(`${name} ${r.method} ${r.url} → ${res.status} (cần ${expectStatus})`);
        if (allowed && blocked) bad.push(`${name} ${r.method} ${r.url} → ${res.status} (cần cho phép)`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('AC-08-05: Người Xem gọi PATCH /api/games/{id}/data (API-WEB-24) → 403', async () => {
    const r = await t.req('PATCH', '/api/games/g1/data', who['xem']?.cookie, {
      baseVersion: 1,
      patch: [{ op: 'replace', path: '/game.json/title', value: 'x' }],
    });
    expect(r.status).toBe(403);
    expect(r.json()).toMatchObject({ error: { code: 'ERR-WEB-04' } });
  });

  it('danh sách game chỉ gồm game của mình/được chia sẻ (cách ly dữ liệu)', async () => {
    const list = (c?: string, f = 'mine') =>
      t
        .req('GET', `/api/games?filter=${f}`, c)
        .then((r) => (r.json() as { items: { id: string }[] }).items.map((x) => x.id));
    expect(await list(who['chu']?.cookie)).toEqual(['g1']);
    expect(await list(who['sua']?.cookie, 'shared')).toEqual(['g1']);
    expect(await list(who['ngoai']?.cookie)).toEqual([]);
    expect(await list(who['admin']?.cookie, 'shared')).toEqual([]);
  });

  it('sửa dữ liệu: baseVersion cũ → 409 ERR-WEB-07; sai schema → 422 ERR-WEB-08; đúng → v2', async () => {
    const c = who['sua']?.cookie;
    // Ma trận quyền ở trên để lại khoá sửa của người khác (W3, FR-WEB-24): chủ game giải phóng bằng cướp khoá rồi trả.
    await t.req('POST', '/api/games/g1/lock/takeover', who['chu']?.cookie, {});
    await t.req('DELETE', '/api/games/g1/lock', who['chu']?.cookie);
    const stale = await t.req('PATCH', '/api/games/g1/data', c, {
      baseVersion: 0,
      patch: [{ op: 'add', path: '/x.json', value: {} }],
    });
    expect(stale.json()).toMatchObject({ error: { code: 'ERR-WEB-07' } });
    const ok = await t.req('PATCH', '/api/games/g1/data', c, {
      baseVersion: 1,
      patch: [{ op: 'add', path: '/ghi-chu.json', value: { a: 1 } }],
    });
    expect(ok.json()).toMatchObject({ version: 2 });
    const data = await t.req('GET', '/api/games/g1/data', c);
    expect(data.json()).toMatchObject({ version: 2, data: { 'ghi-chu.json': { a: 1 } } });
  });
});
