// Khởi động ai-gateway (MOD-WEB-26; DDD-08 §10). Biến môi trường: DATABASE_URL, GEMINI_API_KEY, ELEVENLABS_API_KEY,
// GS_GATEWAY_TOKEN_API, GS_GATEWAY_TOKEN_WORKER, GS_GATEWAY_TOKEN_QA, PORT. Chỉ báo có/không khoá, không in giá trị.
import { randomUUID } from 'node:crypto';

import pg from 'pg';

import { buildGateway } from './server.js';

const env = (k: string): string | undefined => process.env[k] || undefined;
const url = env('DATABASE_URL');
if (!url) throw new Error('Thiếu DATABASE_URL');
const pool = new pg.Pool({ connectionString: url, max: 5 });
const keys = {
  ...(env('GEMINI_API_KEY') ? { gemini: env('GEMINI_API_KEY') as string } : {}),
  ...(env('ELEVENLABS_API_KEY') ? { elevenlabs: env('ELEVENLABS_API_KEY') as string } : {}),
};
const tokens = ['GS_GATEWAY_TOKEN_API', 'GS_GATEWAY_TOKEN_WORKER', 'GS_GATEWAY_TOKEN_QA'].flatMap((k) =>
  env(k) ? [env(k) as string] : [],
);
const app = await buildGateway({ sql: pool, keys, tokens, fetch, now: Date.now, newId: randomUUID });
await app.listen({ host: '0.0.0.0', port: Number(env('PORT') ?? 8081) });
console.log(JSON.stringify({ level: 'info', msg: 'ai-gateway', gemini: !!keys.gemini, elevenlabs: !!keys.elevenlabs }));
