// Khởi động api (MOD-WEB-05; DDD-08 §10). Biến môi trường: DATABASE_URL, PUBLIC_ORIGIN, OIDC_CLIENT_ID,
// OIDC_CLIENT_SECRET, GS_TEMPLATE_DIR, BOOTSTRAP_ADMIN_EMAIL, GS_DEV_LOGIN (chỉ localhost), AI_GATEWAY_URL,
// GS_GATEWAY_TOKEN_API, PORT. DATABASE_URL=pglite:<thư mục> chỉ để thử cục bộ. Không in giá trị bí mật nào.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { monotonicFactory } from 'ulid';

import { buildApp } from './app.js';
import { openDb } from './db/client.js';
import type { AppDeps } from './deps.js';
import { googleOidc } from './oidc.js';
import { bootstrapAdmin } from './services/users.js';

const env = (k: string): string | undefined => process.env[k] || undefined;
const need = (k: string): string => {
  const v = env(k);
  if (!v) throw new Error(`Thiếu biến môi trường ${k}`);
  return v;
};

const publicOrigin = need('PUBLIC_ORIGIN').replace(/\/$/, '');
const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(publicOrigin);
const templateDir = env('GS_TEMPLATE_DIR') ?? 'games/_template/data';
const template = Object.fromEntries(
  ['game.json', 'world.json', 'budgets.json', 'palette.json'].map((f) => [
    f,
    JSON.parse(readFileSync(join(templateDir, f), 'utf8')),
  ]),
);
const { db } = await openDb(need('DATABASE_URL'));
const clientId = env('OIDC_CLIENT_ID');
const clientSecret = env('OIDC_CLIENT_SECRET');
const ulid = monotonicFactory();
const gwUrl = env('AI_GATEWAY_URL');
const gwToken = env('GS_GATEWAY_TOKEN_API');
const bootstrap = env('BOOTSTRAP_ADMIN_EMAIL');

const d: AppDeps = {
  db,
  config: {
    publicOrigin,
    cookieSecure: !local,
    devLogin: local && env('GS_DEV_LOGIN') === '1',
    template,
    ...(bootstrap ? { bootstrapAdminEmail: bootstrap } : {}),
    ...(gwUrl && gwToken ? { gateway: { url: gwUrl, token: gwToken } } : {}),
  },
  oidc: clientId && clientSecret ? await googleOidc(clientId, clientSecret) : null,
  now: Date.now,
  newId: () => ulid(),
  log: {
    info: (o, m) => console.log(JSON.stringify({ level: 'info', msg: m, ...o })),
    error: (o, m) => console.error(JSON.stringify({ level: 'error', msg: m, ...o })),
  },
};
await bootstrapAdmin(d);
const app = await buildApp(d, { logger: true });
await app.listen({ host: '0.0.0.0', port: Number(env('PORT') ?? 8080) });
