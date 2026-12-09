// T-0078: quản trị W2 (FR-WEB-06, 48, 51…54, 58; AC-08-07 phần quản trị thấy sự kiện).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { briefVersions, opsHeartbeats, workerStatus } from './db/schema.js';
import { createGame } from './services/games.js';
import { seedUser, startTestApp, type TestApp } from './test-helpers.js';

let t: TestApp;
let qt: { id: string; cookie: string };
let chu: { id: string; cookie: string };
const TPL = join(import.meta.dirname, '../../../games/_template/data');
const data = Object.fromEntries(
  ['game.json', 'world.json'].map((f) => [f, JSON.parse(readFileSync(join(TPL, f), 'utf8')) as unknown]),
);

beforeAll(async () => {
  t = await startTestApp();
  qt = await seedUser(t, 'qt@x.vn', 'admin');
  chu = await seedUser(t, 'chu@x.vn', 'creator');
  await t.d.db.transaction(async (tx) => {
    await createGame(tx as never, t.d, chu.id, { id: 'g1', name: 'Làng chài', data, source: 'import', summary: '' });
    await tx.insert(briefVersions).values({ gameId: 'g1', n: 1, brief: {}, briefMd: '#', status: 'DaXacNhan' });
  });
});
afterAll(async () => t.close());

describe('quản trị W2', () => {
  it('người không phải quản trị → 403 mọi route quản trị', async () => {
    for (const u of [
      '/api/admin/overview',
      '/api/admin/system',
      '/api/admin/jobs',
      '/api/admin/games',
      '/api/admin/quotas',
      '/api/admin/audit',
    ])
      expect((await t.req('GET', u, chu.cookie)).status, u).toBe(403);
  });

  it('tổng quan: worker mất nhịp + sao lưu quá hạn → cảnh báo error đứng đầu', async () => {
    await t.d.db
      .insert(workerStatus)
      .values({ workerId: 'w1', host: 'h', ready: true, heartbeatAt: new Date(t.clock.t - 120_000) });
    await t.d.db.insert(opsHeartbeats).values({ key: 'backup.db', at: new Date(t.clock.t - 27 * 3600_000), ok: true });
    const o = (await t.req('GET', '/api/admin/overview', qt.cookie)).json() as {
      kpi: { activeUsers7d: number };
      alerts: { kind: string; severity: string }[];
    };
    expect(o.kpi.activeUsers7d).toBe(2);
    expect(o.alerts.map((a) => a.kind)).toEqual(expect.arrayContaining(['worker_down', 'backup_late']));
    expect(o.alerts[0]?.severity).toBe('error');
    const s = (await t.req('GET', '/api/admin/system', qt.cookie)).json() as {
      workers: unknown[];
      backup: { dbAt: string };
    };
    expect(s.workers).toHaveLength(1);
    expect(s.backup.dbAt).not.toBeNull();
  });

  it('huỷ job của người khác kèm lý do → kiểm toán + thông báo người tạo; thử lại tạo job mới', async () => {
    const j = (await t.req('POST', '/api/games/g1/jobs', chu.cookie, { type: 'build', zone: 'z1' })).json() as {
      id: string;
    };
    expect((await t.req('POST', `/api/admin/jobs/${j.id}/cancel`, qt.cookie, {})).status).toBe(400);
    const c = await t.req('POST', `/api/admin/jobs/${j.id}/cancel`, qt.cookie, { reason: 'máy bảo trì' });
    expect(c.json()).toEqual({ status: 'DaHuy' });
    const n = (await t.req('GET', '/api/notifications', chu.cookie)).json() as { items: { kind: string }[] };
    expect(n.items.map((x) => x.kind)).toContain('admin_job');
    const r = await t.req('POST', `/api/admin/jobs/${j.id}/retry`, qt.cookie, { reason: 'chạy lại' });
    expect(r.status).toBe(202);
    const list = (await t.req('GET', '/api/admin/jobs?status=Cho', qt.cookie)).json() as {
      items: { requestedBy: string; gameName: string }[];
    };
    expect(list.items[0]).toMatchObject({ requestedBy: chu.id, gameName: 'Làng chài' });
  });

  it('kiểm toán: lọc theo hành động; CSV có BOM, chống công thức', async () => {
    const a = (await t.req('GET', '/api/admin/audit?action=job_cancel_admin', qt.cookie)).json() as {
      items: { action: string }[];
    };
    expect(a.items.length).toBe(1);
    await t.req('POST', '/api/admin/announcements', qt.cookie, {
      text: '=HYPERLINK("x")',
      level: 'ThongTin',
      showFrom: new Date(t.clock.t - 1000).toISOString(),
      showUntil: new Date(t.clock.t + 3600_000).toISOString(),
    });
    const csv = await t.app.inject({
      method: 'GET',
      url: '/api/admin/audit?format=csv',
      headers: { cookie: `gs_sid=${qt.cookie}` },
    });
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.body.startsWith('﻿id,at,')).toBe(true);
    expect(csv.body).not.toMatch(/,"?=HYPERLINK/);
  });

  it('thông báo hệ thống: kiểm độ dài, hiện cho mọi người trong khoảng thời gian', async () => {
    const bad = await t.req('POST', '/api/admin/announcements', qt.cookie, {
      text: 'x'.repeat(201),
      level: 'ThongTin',
      showFrom: new Date(t.clock.t).toISOString(),
      showUntil: new Date(t.clock.t + 1000).toISOString(),
    });
    expect(bad.status).toBe(400);
    const pub = (await t.req('GET', '/api/announcements', chu.cookie)).json() as { items: { level: string }[] };
    expect(pub.items).toHaveLength(1);
    t.clock.t += 2 * 3600_000;
    expect(((await t.req('GET', '/api/announcements', chu.cookie)).json() as { items: unknown[] }).items).toHaveLength(
      0,
    );
  });

  it('danh sách game + quản trị mở game chỉ đọc; hạn mức sửa có hiệu lực ngay', async () => {
    const g = (await t.req('GET', '/api/admin/games?q=chài', qt.cookie)).json() as {
      items: { id: string; ownerName: string }[];
    };
    expect(g.items).toMatchObject([{ id: 'g1', ownerName: expect.any(String) }]);
    expect((await t.req('GET', '/api/games/g1/data', qt.cookie)).status).toBe(200);
    expect((await t.req('POST', '/api/games/g1/jobs', qt.cookie, { type: 'build' })).status).toBe(403);
    const put = await t.req('PUT', '/api/admin/quotas', qt.cookie, { users: [{ userId: chu.id, concurrentJobs: 0 }] });
    expect(put.status).toBe(200);
    const r = await t.req('POST', '/api/games/g1/jobs', chu.cookie, { type: 'qa', zone: 'z1' });
    expect(r.status).toBe(429);
    expect(
      (await t.req('PUT', '/api/admin/quotas', qt.cookie, { users: [{ userId: chu.id, maxGames: -1 }] })).status,
    ).toBe(400);
  });
});
