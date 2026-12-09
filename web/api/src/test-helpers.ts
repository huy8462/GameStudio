// Dựng api trên PGlite (PostgreSQL trong tiến trình) cho test: cùng lược đồ, cùng migration; OIDC giả; đồng hồ tiêm.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { FastifyInstance } from 'fastify';
import { monotonicFactory } from 'ulid';

import { ObjectStore } from '@gamestudio/web-shared/node';

import { buildApp } from './app.js';
import { MIGRATIONS_DIR, schema, type Db } from './db/client.js';
import type { AppDeps } from './deps.js';
import type { OidcProvider } from './oidc.js';

export const ORIGIN = 'http://localhost:5173';
const TEMPLATE_DIR = join(import.meta.dirname, '../../../games/_template/data');

export interface TestApp {
  app: FastifyInstance;
  d: AppDeps;
  clock: { t: number };
  oidcEmail: { email: string; verified: boolean };
  /** Đăng nhập thử, trả cookie gs_sid. */
  login(email: string): Promise<string>;
  req(
    method: string,
    url: string,
    cookie?: string,
    body?: unknown,
  ): Promise<{ status: number; json: () => unknown; headers: Record<string, unknown> }>;
  close(): Promise<void>;
}

export async function startTestApp(): Promise<TestApp> {
  const pg = new PGlite();
  const db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  const clock = { t: Date.UTC(2026, 11, 9, 3) };
  const ulid = monotonicFactory(() => 0.5);
  const oidcEmail = { email: 'a@x.vn', verified: true };
  const oidc: OidcProvider = {
    start: () =>
      Promise.resolve({
        url: 'https://accounts.google.com/o/oauth2/auth?x=1',
        st: { verifier: 'v', state: 's', nonce: 'n' },
      }),
    callback: () => Promise.resolve({ email: oidcEmail.email, emailVerified: oidcEmail.verified, name: 'Thử' }),
  };
  const template = Object.fromEntries(
    ['game.json', 'world.json', 'budgets.json', 'palette.json'].map((f) => [
      f,
      JSON.parse(readFileSync(join(TEMPLATE_DIR, f), 'utf8')),
    ]),
  );
  const d: AppDeps = {
    db: db as unknown as Db,
    config: {
      publicOrigin: ORIGIN,
      cookieSecure: false,
      devLogin: true,
      template,
      stepsDir: join(import.meta.dirname, '../../../engine/build/steps'),
      previewSecret: 'x'.repeat(32),
      engineVersion: '0.1.0',
    },
    oidc,
    objects: new ObjectStore(mkdtempSync(join(tmpdir(), 'gs-api-obj-'))),
    now: () => clock.t,
    newId: () => ulid(clock.t),
    log: { info: () => undefined, error: () => undefined },
  };
  const app = await buildApp(d);
  const req: TestApp['req'] = async (method, url, cookie, body) => {
    const r = await app.inject({
      method: method as 'GET',
      url,
      headers: { origin: ORIGIN, ...(cookie ? { cookie: `gs_sid=${cookie}` } : {}) },
      ...(body !== undefined ? { payload: body as object } : {}),
    });
    return { status: r.statusCode, json: () => r.json(), headers: r.headers };
  };
  return {
    app,
    d,
    clock,
    oidcEmail,
    req,
    async login(email) {
      const r = await app.inject({
        method: 'POST',
        url: '/api/auth/dev',
        headers: { origin: ORIGIN },
        payload: { email },
      });
      if (r.statusCode !== 204) throw new Error(`login ${email}: ${r.statusCode} ${r.body}`);
      const c = r.cookies.find((x) => x.name === 'gs_sid');
      if (!c) throw new Error('không có cookie');
      return c.value;
    },
    close: async () => {
      await app.close();
      await pg.close();
    },
  };
}

/** Thêm người dùng trực tiếp (bỏ qua lời mời) rồi đăng nhập. */
export async function seedUser(
  t: TestApp,
  email: string,
  role: 'admin' | 'creator' | 'viewer',
): Promise<{ id: string; cookie: string }> {
  const { invitations } = schema;
  await t.d.db.insert(invitations).values({ id: t.d.newId(), email, role });
  const cookie = await t.login(email);
  const me = (await t.req('GET', '/api/me', cookie)).json() as { id: string };
  return { id: me.id, cookie };
}
