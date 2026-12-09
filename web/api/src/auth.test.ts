// Đăng nhập, lời mời, khoá tài khoản, CSRF (FR-WEB-01, 02, 03, 46, 49; AC-08-01; PSC-WEB-01, 16; ERR-WEB-01…04, 13).
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { auditLog, invitations } from './db/schema.js';
import { seedUser, startTestApp, type TestApp } from './test-helpers.js';

let t: TestApp;
beforeEach(async () => {
  t = await startTestApp();
});
afterEach(async () => t.close());

async function oidcLogin(email: string, verified = true) {
  t.oidcEmail.email = email;
  t.oidcEmail.verified = verified;
  const s = await t.app.inject({ method: 'GET', url: '/api/auth/google/start' });
  expect(s.statusCode).toBe(302);
  expect(s.headers['location']).toContain('accounts.google.com');
  const oc = s.cookies.find((c) => c.name === 'gs_oidc');
  const cb = await t.app.inject({
    method: 'GET',
    url: '/api/auth/google/callback?code=c&state=s',
    headers: { cookie: `gs_oidc=${oc?.value ?? ''}` },
  });
  return { location: String(cb.headers['location']), sid: cb.cookies.find((c) => c.name === 'gs_sid') };
}

describe('đăng nhập Google + lời mời', () => {
  it('AC-08-01: email chưa mời → /login?err=ERR-WEB-01, ghi kiểm toán login_denied, không có phiên', async () => {
    const r = await oidcLogin('lạ@x.vn'.replace('ạ', 'a'));
    expect(r.location).toBe('/login?err=ERR-WEB-01');
    expect(r.sid).toBeUndefined();
    const a = await t.d.db.select().from(auditLog).where(eq(auditLog.action, 'login_denied'));
    expect(a).toHaveLength(1);
  });

  it('email chưa xác minh → ERR-WEB-01 dù đã mời', async () => {
    await t.d.db.insert(invitations).values({ id: 'i1', email: 'b@x.vn', role: 'creator' });
    expect((await oidcLogin('b@x.vn', false)).location).toBe('/login?err=ERR-WEB-01');
  });

  it('đã mời → phiên HttpOnly SameSite=Lax, lời mời DaDung, vai trò theo lời mời; chữ hoa email không ảnh hưởng', async () => {
    await t.d.db.insert(invitations).values({ id: 'i1', email: 'b@x.vn', role: 'creator' });
    const r = await oidcLogin('B@X.vn');
    expect(r.location).toBe('/');
    expect(r.sid?.httpOnly).toBe(true);
    expect(r.sid?.sameSite).toBe('Lax');
    const me = await t.req('GET', '/api/me', r.sid?.value);
    expect(me.json()).toMatchObject({ email: 'b@x.vn', role: 'creator' });
    const inv = await t.d.db.select().from(invitations).where(eq(invitations.id, 'i1'));
    expect(inv[0]?.status).toBe('DaDung');
  });

  it('chưa đăng nhập → 401 ERR-WEB-03; đăng xuất thu hồi phiên', async () => {
    expect((await t.req('GET', '/api/me')).status).toBe(401);
    const u = await seedUser(t, 'c@x.vn', 'creator');
    expect((await t.req('POST', '/api/auth/logout', u.cookie)).status).toBe(204);
    expect((await t.req('GET', '/api/me', u.cookie)).json()).toMatchObject({ error: { code: 'ERR-WEB-03' } });
  });

  it('phiên nhàn rỗi quá 12 giờ → 401', async () => {
    const u = await seedUser(t, 'c@x.vn', 'creator');
    t.clock.t += 13 * 3600_000;
    expect((await t.req('GET', '/api/me', u.cookie)).status).toBe(401);
  });
});

describe('quản trị: mời, khoá, bảo vệ quản trị cuối (FR-WEB-01, 03; PSC-WEB-16)', () => {
  it('mời → đăng nhập được; huỷ lời mời → không đăng nhập được', async () => {
    const a = await seedUser(t, 'admin@x.vn', 'admin');
    const inv = await t.req('POST', '/api/admin/invites', a.cookie, { email: 'n@x.vn', role: 'viewer' });
    expect(inv.status).toBe(201);
    const inv2 = await t.req('POST', '/api/admin/invites', a.cookie, { email: 'm@x.vn', role: 'creator' });
    const id2 = (inv2.json() as { id: string }).id;
    expect((await t.req('DELETE', `/api/admin/invites/${id2}`, a.cookie)).status).toBe(204);
    expect((await oidcLogin('n@x.vn')).location).toBe('/');
    expect((await oidcLogin('m@x.vn')).location).toBe('/login?err=ERR-WEB-01');
    const audits = (await t.d.db.select().from(auditLog)).map((x) => x.action);
    expect(audits).toEqual(expect.arrayContaining(['invite', 'invite_cancel', 'login', 'login_denied']));
  });

  it('khoá → mọi phiên bị chặn ngay; đăng nhập lại → ERR-WEB-02; mở khoá → vào được', async () => {
    const a = await seedUser(t, 'admin@x.vn', 'admin');
    const u = await seedUser(t, 'c@x.vn', 'creator');
    expect((await t.req('PATCH', `/api/admin/users/${u.id}`, a.cookie, { status: 'BiKhoa' })).status).toBe(200);
    expect((await t.req('GET', '/api/me', u.cookie)).status).toBe(401);
    expect((await oidcLogin('c@x.vn')).location).toBe('/login?err=ERR-WEB-02');
    await t.req('PATCH', `/api/admin/users/${u.id}`, a.cookie, { status: 'HoatDong' });
    expect((await oidcLogin('c@x.vn')).location).toBe('/');
  });

  it('không khoá/hạ chính mình hay quản trị cuối (ERR-WEB-13); người tạo game gọi API quản trị → 403', async () => {
    const a = await seedUser(t, 'admin@x.vn', 'admin');
    const r = await t.req('PATCH', `/api/admin/users/${a.id}`, a.cookie, { role: 'creator' });
    expect(r.json()).toMatchObject({ error: { code: 'ERR-WEB-13' } });
    const b = await seedUser(t, 'admin2@x.vn', 'admin');
    expect((await t.req('PATCH', `/api/admin/users/${b.id}`, a.cookie, { role: 'creator' })).status).toBe(200);
    expect((await t.req('PATCH', `/api/admin/users/${a.id}`, a.cookie, { status: 'BiKhoa' })).status).toBe(409);
    const u = await seedUser(t, 'c@x.vn', 'creator');
    expect((await t.req('GET', '/api/admin/users', u.cookie)).json()).toMatchObject({ error: { code: 'ERR-WEB-04' } });
  });
});

describe('CSRF và bảo mật (FR-WEB-46)', () => {
  it('ghi không có Origin đúng → 403; header phụ có mặt', async () => {
    const u = await seedUser(t, 'c@x.vn', 'creator');
    const r = await t.app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { origin: 'https://evil.example', cookie: `gs_sid=${u.cookie}` },
    });
    expect(r.statusCode).toBe(403);
    const ok = await t.req('GET', '/api/me', u.cookie);
    expect(ok.headers['x-content-type-options']).toBe('nosniff');
    expect(ok.headers['cache-control']).toBe('no-store');
  });

  it('cấu hình AI không nhận khoá (FR-WEB-43)', async () => {
    const a = await seedUser(t, 'admin@x.vn', 'admin');
    const r = await t.req('PUT', '/api/admin/config', a.cookie, {
      ai: [{ task: 'image', provider: 'gemini', model: 'm', apiKey: 'x' }],
    });
    expect(r.status).toBe(400);
    expect(
      (await t.req('PUT', '/api/admin/config', a.cookie, { ai: [{ task: 'image', provider: 'gemini', model: 'm' }] }))
        .status,
    ).toBe(200);
    expect((await t.req('GET', '/api/admin/config', a.cookie)).json()).toMatchObject({
      ai: [{ task: 'image', configured: false }],
    });
  });

  it('route thiếu action → khởi động thất bại (PSC-WEB-02)', async () => {
    const { buildApp } = await import('./app.js');
    const app = await buildApp(t.d);
    expect(() => app.get('/api/x', async () => 1)).toThrow(/thiếu config.action/);
    await app.close();
  });
});
