// Kết nối CSDL (MOD-WEB-18; ADR-028 PostgreSQL 17 + Drizzle). Máy chủ: node-postgres, pool 20.
// Test: PGlite trong tiến trình (test-helpers.ts), cùng lược đồ và cùng migration SQL sinh bằng drizzle-kit.
import { fileURLToPath } from 'node:url';

import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

import * as schema from './schema.js';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export { schema };

/** Thư mục migration (web/api/drizzle), đúng cho cả src/db lẫn dist/db. */
export const MIGRATIONS_DIR = fileURLToPath(new URL('../../drizzle', import.meta.url));

/** `pglite:<thư mục>`: PostgreSQL trong tiến trình, CHỈ để thử cục bộ (máy dev không cài PostgreSQL); máy chủ dùng postgres://. */
/** SQL thuần (query(text, params) → {rows}) cho worker chạy trong cùng tiến trình khi thử cục bộ. */
export interface RawSql {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export async function openDb(url: string): Promise<{ db: Db; raw: RawSql; close: () => Promise<void> }> {
  if (!url.startsWith('pglite:')) return openPostgres(url);
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle: dz } = await import('drizzle-orm/pglite');
  const { migrate: mg } = await import('drizzle-orm/pglite/migrator');
  const pgl = new PGlite(url.slice('pglite:'.length) || undefined);
  const db = dz(pgl, { schema });
  await mg(db, { migrationsFolder: MIGRATIONS_DIR });
  return { db: db as unknown as Db, raw: pgl as unknown as RawSql, close: () => pgl.close() };
}

export async function openPostgres(url: string): Promise<{ db: Db; raw: RawSql; close: () => Promise<void> }> {
  const pool = new pg.Pool({ connectionString: url, max: 20 });
  const db = drizzle(pool, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  return { db: db as unknown as Db, raw: pool as unknown as RawSql, close: () => pool.end() };
}
