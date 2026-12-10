# @gamestudio/web-api

API Web Studio (MOD-WEB-05…19; DDD-08). Fastify 5, PostgreSQL 17 + Drizzle (migration `drizzle/`, sinh bằng
`pnpm --filter @gamestudio/web-api db:generate`).

- Đăng nhập Google OIDC (PKCE, state, nonce) chỉ cho email đã mời; phiên `gs_sid` (CSDL giữ SHA-256).
- Mỗi route khai báo `config.action` (ma trận `@gamestudio/web-shared`); thiếu → không khởi động.
- Tiếp nhận/chat qua cầu nối: máy chủ phát lại phiên với `RelayLlmClient`, trả `pending` cho trình duyệt (CR-13).
- Biến môi trường: xem đầu `src/main.ts`. `DATABASE_URL=pglite:<thư mục>` chỉ để thử cục bộ.
- Test: PGlite trong tiến trình (`src/test-helpers.ts`).
