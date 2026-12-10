# @gamestudio/web-app

SPA Web Studio W1 (React 19 + Vite): đăng nhập, thư viện, tạo game từ mô tả qua cầu nối, chat theo game, quản trị
(mời, khoá, sử dụng, cấu hình AI). Không giữ khoá nào; `pnpm --filter @gamestudio/web-app scan:keys` quét bản build.

- Dev: `pnpm --filter @gamestudio/web-app dev` (proxy `/api` → 8080).
- E2E: `web/app/e2e/intake-flow.e2e.mjs` (xem đầu tệp; `E2E_REAL_CLAUDE=1` dùng Claude Code thật).
