// MOD-WEB-18: sinh migration SQL từ src/db/schema.ts (`pnpm --filter @gamestudio/web-api db:generate`).
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
});
