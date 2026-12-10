// Khởi động api (MOD-WEB-05; DDD-08 §10). Biến môi trường: DATABASE_URL, PUBLIC_ORIGIN, OIDC_CLIENT_ID,
// OIDC_CLIENT_SECRET, GS_TEMPLATE_DIR, BOOTSTRAP_ADMIN_EMAIL, GS_DEV_LOGIN (chỉ localhost), AI_GATEWAY_URL,
// GS_GATEWAY_TOKEN_API, PORT; W2: GS_OBJECTS_DIR, GS_STEPS_DIR, GS_PREVIEW_SECRET, GS_ENGINE_VERSION, GS_INPROC_WORKER. DATABASE_URL=pglite:<thư mục> chỉ để thử cục bộ. Không in giá trị bí mật nào.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { monotonicFactory } from 'ulid';

import { ObjectStore } from '@gamestudio/web-shared/node';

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
const { db, raw } = await openDb(need('DATABASE_URL'));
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
    stepsDir: env('GS_STEPS_DIR') ?? 'engine/build/steps',
    ...(env('GS_PREVIEW_SECRET') ? { previewSecret: need('GS_PREVIEW_SECRET') } : {}),
    engineVersion: env('GS_ENGINE_VERSION') ?? '0.1.0',
    ...(env('GS_OBJECT_CAPACITY_GB') ? { objectCapacityBytes: Number(env('GS_OBJECT_CAPACITY_GB')) * 1024 ** 3 } : {}),
  },
  objects: new ObjectStore(resolve(env('GS_OBJECTS_DIR') ?? '/srv/gs-objects')),
  oidc: clientId && clientSecret ? await googleOidc(clientId, clientSecret) : null,
  now: Date.now,
  newId: () => ulid(),
  log: {
    info: (o, m) => console.log(JSON.stringify({ level: 'info', msg: m, ...o })),
    error: (o, m) => console.error(JSON.stringify({ level: 'error', msg: m, ...o })),
  },
};
await bootstrapAdmin(d);
// Thử cục bộ (pglite chỉ một tiến trình): GS_INPROC_WORKER=1 chạy worker trong tiến trình api (T-0075).
if (env('GS_INPROC_WORKER') === '1') {
  const { Worker } = await import('@gamestudio/web-worker');
  const w = new Worker({
    id: `inproc-${process.pid}`,
    host: 'local',
    version: '0.1.0',
    db: raw,
    objects: d.objects,
    engineBin: ['node', resolve(env('GS_ENGINE_BIN') ?? 'engine/cli/dist/main.js')],
    workRoot: resolve(env('GS_WORK_DIR') ?? '.data/work'),
    log: (o, m) => d.log.info(o, m),
  });
  await w.start();
}
const app = await buildApp(d, { logger: true });
// T-0096 (NFR-WEB-09): chạy cục bộ (đăng nhập dev có thể bật) chỉ nghe 127.0.0.1, không lộ ra mạng; HOST ghi đè.
await app.listen({ host: env('HOST') ?? (local ? '127.0.0.1' : '0.0.0.0'), port: Number(env('PORT') ?? 8080) });
