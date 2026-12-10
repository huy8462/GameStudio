// @gamestudio/web-api: API công khai (dựng app cho main.ts và test).
export { buildApp } from './app.js';
export { openDb, openPostgres, MIGRATIONS_DIR, type Db } from './db/client.js';
export type { ApiConfig, AppDeps } from './deps.js';
export { googleOidc, type OidcClaims, type OidcProvider, type OidcState } from './oidc.js';
export { bootstrapAdmin } from './services/users.js';
