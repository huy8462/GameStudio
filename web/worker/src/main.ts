// Khởi động worker (MOD-WEB-21; DDD-08 §10). Biến môi trường: DATABASE_URL (postgres://), GS_OBJECTS_DIR, GS_WORK_DIR,
// GS_ENGINE_BIN (mặc định engine/cli/dist/main.js), GS_WORKER_ID, GS_WORKER_HEAVY, GS_WORKER_LIGHT. Không in bí mật.
import { hostname } from 'node:os';
import { resolve } from 'node:path';

import pg from 'pg';

import { ObjectStore } from '@gamestudio/web-shared/node';

import { Worker } from './worker.js';

const env = (k: string): string | undefined => process.env[k] || undefined;
const url = env('DATABASE_URL');
if (!url?.startsWith('postgres')) throw new Error('Thiếu DATABASE_URL postgres:// (worker riêng cần PostgreSQL thật)');
const pool = new pg.Pool({ connectionString: url, max: 5 });
const w = new Worker({
  id: env('GS_WORKER_ID') ?? `${hostname()}-${process.pid}`,
  host: hostname(),
  version: '0.1.0',
  db: pool,
  objects: new ObjectStore(resolve(env('GS_OBJECTS_DIR') ?? '/srv/gs-objects')),
  engineBin: ['node', resolve(env('GS_ENGINE_BIN') ?? 'engine/cli/dist/main.js')],
  workRoot: resolve(env('GS_WORK_DIR') ?? '/work'),
  slots: { heavy: Number(env('GS_WORKER_HEAVY') ?? 1), light: Number(env('GS_WORKER_LIGHT') ?? 1) },
  log: (o, msg) => console.log(JSON.stringify({ level: 'info', msg, ...o })),
});
await w.start();
const stop = () => void w.stop().then(() => pool.end());
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
