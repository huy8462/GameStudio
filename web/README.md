# web/

Web Studio (TSD-08, DDD-08; ADR-027…032, ADR-035). W1 dựng ngày 09/12/2026 (CR-13, phiếu T-0067…T-0072); W2 (CR-14, ADR-039, phiếu T-0073…T-0080); W3 editor (CR-15, phiếu T-0081…T-0088); W4 xuất bản, link chơi thử, chia sẻ, kho asset, xuất/nhập gói (CR-16, phiếu T-0089…T-0095).

| Thư mục | Gói | Ghi chú |
|---|---|---|
| `shared/` | `@gamestudio/web-shared` | DTO, mã lỗi, ma trận quyền, giao thức cầu nối |
| `api/` | `@gamestudio/web-api` | Fastify + PostgreSQL 17 + Drizzle; đăng nhập, quyền, thư viện, chat, tiếp nhận; W2: job, phiên bản, hạn mức, xem trước, quản trị vận hành; W3: khoá sửa, đề xuất thay đổi, duyệt asset, hội thoại; W4: xuất bản, link `/p/`, `/play/`, kho asset, gói |
| `ai-gateway/` | `@gamestudio/web-ai-gateway` | **chỉ nơi này giữ khoá AI** (Gemini, ElevenLabs; ADR-031); không có Claude (ADR-035) |
| `bridge/` | `@gamestudio/web-bridge` | `gs-bridge`: cầu nối Claude Code chạy trên máy người dùng (127.0.0.1) |
| `app/` | `@gamestudio/web-app` | SPA React 19 + Vite |
| `worker/` | `@gamestudio/web-worker` | W2: hàng đợi trên bảng `jobs` (ADR-039), gọi `engine` qua tiến trình con |
| `deploy/` | không phải gói | `compose.yaml`, `Caddyfile`, `Dockerfile.node`, `backup/` |

Soạn game: trình duyệt ↔ `gs-bridge` (máy người dùng) ↔ `claude -p`; máy chủ chỉ phát lại phiên và kiểm `outputSchema`.

Chạy thử cục bộ (không cần PostgreSQL):

```
pnpm --filter "@gamestudio/web-*..." build
DATABASE_URL=pglite:.data/pg PUBLIC_ORIGIN=http://localhost:5173 GS_DEV_LOGIN=1 BOOTSTRAP_ADMIN_EMAIL=<email> node web/api/dist/main.js
pnpm --filter @gamestudio/web-app dev
node web/bridge/dist/main.js --origin http://localhost:5173
```

W2 cục bộ: thêm `GS_INPROC_WORKER=1 GS_OBJECTS_DIR=.data/objects` cho api để chạy worker cùng tiến trình (pglite);
player Unity đặt ở `.data/objects/public/engine/0.1.0/`.

Luật phụ thuộc kiểm bằng `pnpm depcruise` (`.dependency-cruiser.cjs`): app không tới api/gateway/worker/bridge; máy chủ không
tới Claude Code CLI (`server-no-claude-cli`).
