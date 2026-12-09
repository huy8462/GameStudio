// T-0074, T-0076: job (tạo, trùng, hạn mức đồng thời, huỷ, SSE thăm dò, thông báo), phiên bản (FR-WEB-31…33, AC-08-08),
// hạn mức (FR-WEB-06, 07, AC-08-07 phần job/số game).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { JobView } from '@gamestudio/web-shared';

import { auditLog, briefVersions, gameVersions, jobs, quotas } from './db/schema.js';
import { createGame } from './services/games.js';
import { seedUser, startTestApp, type TestApp } from './test-helpers.js';

let t: TestApp;
let chu: { id: string; cookie: string };
let xem: { id: string; cookie: string };
const TPL = join(import.meta.dirname, '../../../games/_template/data');
const data = Object.fromEntries(
  ['game.json', 'world.json', 'budgets.json', 'palette.json'].map((f) => [
    f,
    JSON.parse(readFileSync(join(TPL, f), 'utf8')) as unknown,
  ]),
);

beforeAll(async () => {
  t = await startTestApp();
  chu = await seedUser(t, 'chu@x.vn', 'creator');
  xem = await seedUser(t, 'xem@x.vn', 'creator');
  await t.d.db.transaction(async (tx) => {
    await createGame(tx as never, t.d, chu.id, { id: 'g1', name: 'G1', data, source: 'import', summary: 'tạo' });
    await tx.insert(briefVersions).values({ gameId: 'g1', n: 1, brief: {}, briefMd: '# G1', status: 'DaXacNhan' });
  });
  await t.req('PUT', '/api/games/g1/members', chu.cookie, { members: [{ userId: xem.id, perm: 'xem' }] });
});
afterAll(async () => t.close());

const patch = async (base: number, title: string) =>
  t.req('PATCH', '/api/games/g1/data', chu.cookie, {
    baseVersion: base,
    patch: [{ op: 'replace', path: '/game.json/title', value: title }],
    summary: `đổi tên ${title}`,
  });

describe('job', () => {
  it('tạo job build: 202 + JobView + cảnh báo worker chưa sẵn; trùng đầu vào → trả job cũ', async () => {
    const r = await t.req('POST', '/api/games/g1/jobs', chu.cookie, { type: 'build', zone: 'z1', tier: 'vua' });
    expect(r.status).toBe(202);
    const j = r.json() as JobView & { warning?: string };
    expect(j).toMatchObject({
      type: 'build',
      status: 'Cho',
      params: { zone: 'z1', tier: 'vua' },
      warning: 'ERR-WEB-11',
    });
    const again = (
      await t.req('POST', '/api/games/g1/jobs', chu.cookie, { type: 'build', zone: 'z1', tier: 'vua' })
    ).json() as JobView;
    expect(again.id).toBe(j.id);
    const row = (await t.d.db.select().from(jobs).where(eq(jobs.id, j.id)))[0];
    expect(row?.snapshotRef).toMatch(/^private\/data\//);
    const snap = (await t.d.objects.getSnapshot(row?.snapshotRef ?? '')) as { brief: { confirmed: boolean } };
    expect(snap.brief.confirmed).toBe(true);
    // FR-WEB-14: thẻ job trong chat.
    const chat = (await t.req('GET', '/api/games/g1/chat', chu.cookie)).json() as { items: { kind: string }[] };
    expect(chat.items.some((m) => m.kind === 'job')).toBe(true);
  });

  it('kiểm tham số: type lạ, zone sai, stale cho qa → 400; người xem → 403', async () => {
    for (const b of [
      { type: 'rm' },
      { type: 'build', zone: '../x' },
      { type: 'qa', stale: true },
      { type: 'build', tier: 'x' },
    ])
      expect((await t.req('POST', '/api/games/g1/jobs', chu.cookie, b)).status).toBe(400);
    expect((await t.req('POST', '/api/games/g1/jobs', xem.cookie, { type: 'build' })).status).toBe(403);
  });

  it('hạn mức job đồng thời (mặc định 2): job thứ 3 → 429 ERR-WEB-05, ghi quota_block', async () => {
    expect((await t.req('POST', '/api/games/g1/jobs', chu.cookie, { type: 'qa', zone: 'z1' })).status).toBe(202);
    const r = await t.req('POST', '/api/games/g1/jobs', chu.cookie, { type: 'bake', zone: 'z1' });
    expect(r.status).toBe(429);
    expect((r.json() as { error: { code: string } }).error.code).toBe('ERR-WEB-05');
    const a = await t.d.db.select().from(auditLog).where(eq(auditLog.action, 'quota_block'));
    expect(a.length).toBeGreaterThan(0);
    // Quản trị nâng hạn mức có hiệu lực ngay (FR-WEB-07).
    await t.d.db.update(quotas).set({ concurrentJobs: 5 }).where(eq(quotas.userId, chu.id));
    expect((await t.req('POST', '/api/games/g1/jobs', chu.cookie, { type: 'bake', zone: 'z1' })).status).toBe(202);
  });

  it('huỷ job chờ → DaHuy; SSE thăm dò thấy job.created/job.done; người xem không huỷ được', async () => {
    const list = (await t.req('GET', '/api/games/g1/jobs', chu.cookie)).json() as JobView[];
    const bake = list.find((j) => j.type === 'bake');
    expect(bake).toBeDefined();
    expect((await t.req('POST', `/api/jobs/${bake?.id}/cancel`, xem.cookie, {})).status).toBe(403);
    const c = await t.req('POST', `/api/jobs/${bake?.id}/cancel`, chu.cookie, {});
    expect(c.json()).toEqual({ status: 'DaHuy' });
    const ev = (await t.req('GET', '/api/events?game=g1&poll=1&after=0', chu.cookie)).json() as {
      events: { type: string }[];
    };
    expect(ev.events.map((e) => e.type)).toEqual(expect.arrayContaining(['job.created', 'job.done', 'data.version']));
    expect((await t.req('GET', `/api/jobs/${bake?.id}`, chu.cookie)).json()).toMatchObject({ status: 'DaHuy' });
    const ngoai = await seedUser(t, 'ngoai@x.vn', 'creator');
    expect((await t.req('GET', `/api/jobs/${bake?.id}`, ngoai.cookie)).status).toBe(404);
    expect((await t.req('GET', '/api/events?game=g1&poll=1', ngoai.cookie)).status).toBe(404);
  });
});

describe('phiên bản', () => {
  it('mỗi thay đổi một mốc bất biến; mốc 20 là full, còn lại patch; đọc lại đúng hash', async () => {
    // Cách nhau > 60 s để không gộp mốc (FR-WEB-27, W3).
    for (let i = 1; i <= 21; i++) {
      t.clock.t += 61_000;
      expect((await patch(i, `T${i}`)).status).toBe(200);
    }
    const rows = await t.d.db.select().from(gameVersions).where(eq(gameVersions.gameId, 'g1'));
    expect(rows.find((r) => r.n === 20)?.kind).toBe('full');
    expect(rows.find((r) => r.n === 7)?.kind).toBe('patch');
    expect(rows.find((r) => r.n === 7)?.data).toBeNull();
    const v7 = (await t.req('GET', '/api/games/g1/data?version=7', chu.cookie)).json() as {
      data: { 'game.json': { title: string } };
    };
    expect(v7.data['game.json'].title).toBe('T6');
    const v21 = (await t.req('GET', '/api/games/g1/data?version=21', chu.cookie)).json() as {
      data: { 'game.json': { title: string } };
    };
    expect(v21.data['game.json'].title).toBe('T20');
  });

  it('dòng thời gian, khác biệt, đặt tên/gắn sao', async () => {
    const page = (await t.req('GET', '/api/games/g1/versions', chu.cookie)).json() as {
      items: { n: number; source: string }[];
    };
    expect(page.items[0]).toMatchObject({ n: 22, source: 'editor' });
    const diff = (await t.req('GET', '/api/games/g1/versions/1/diff/3', chu.cookie)).json() as { changes: unknown[] };
    expect(diff.changes).toEqual([
      expect.objectContaining({ file: 'game.json', kind: 'change', pointer: '/title', after: 'T2' }),
    ]);
    expect(
      (await t.req('PATCH', '/api/games/g1/versions/3', chu.cookie, { name: 'Mốc đẹp', starred: true })).status,
    ).toBe(200);
    const again = (await t.req('GET', '/api/games/g1/versions', chu.cookie)).json() as {
      items: { n: number; name: string | null; starred: boolean }[];
    };
    expect(again.items.find((v) => v.n === 3)).toMatchObject({ name: 'Mốc đẹp', starred: true });
    expect((await t.req('PATCH', '/api/games/g1/versions/3', xem.cookie, { starred: false })).status).toBe(403);
  });

  it('AC-08-08: khôi phục mốc cũ → mốc mới nguồn restore, lịch sử giữ nguyên', async () => {
    const r = await t.req('POST', '/api/games/g1/versions/3/restore', chu.cookie, {});
    expect(r.json()).toMatchObject({ version: 23 });
    const head = (await t.req('GET', '/api/games/g1/data', chu.cookie)).json() as {
      version: number;
      data: { 'game.json': { title: string } };
    };
    expect(head).toMatchObject({ version: 23 });
    expect(head.data['game.json'].title).toBe('T2');
    const page = (await t.req('GET', '/api/games/g1/versions', chu.cookie)).json() as {
      items: { n: number; source: string; summary: string }[];
    };
    expect(page.items[0]).toMatchObject({ n: 23, source: 'restore', summary: 'Khôi phục #3' });
    expect(page.items).toHaveLength(23);
  });
});

describe('hạn mức và sử dụng', () => {
  it('GET /api/me/usage', async () => {
    const u = (await t.req('GET', '/api/me/usage', chu.cookie)).json() as { jobs: { active: number; limit: number } };
    expect(u.jobs).toEqual({ active: 2, limit: 5 });
  });

  it('số game: chạm hạn mức → nhân bản bị chặn 429', async () => {
    const qt = await seedUser(t, 'qt@x.vn', 'admin');
    await t.d.db.update(quotas).set({ maxGames: 1 }).where(eq(quotas.userId, chu.id));
    const r = await t.req('POST', '/api/games/g1/duplicate', chu.cookie, {});
    expect(r.status).toBe(429);
    // AC-08-07: quản trị thấy sự kiện chặn.
    const n = (await t.req('GET', '/api/notifications', qt.cookie)).json() as { items: { kind: string }[] };
    expect(n.items.map((x) => x.kind)).toContain('quota_block');
  });
});
