# Bàn giao W1 (09/12/2026: chờ Huy duyệt G-W1)

Đọc kèm: `docs/gates/G-W1.md`, `docs/CR/CR-13-W1-CLAUDE-CODE-CAU-NOI.md` (chờ duyệt), phiếu `docs/tickets/T-0067…T-0072.md`, `web/README.md`.

## Trạng thái repo

- Nhánh `claude/project-thread-jl53xz` (từ main 9551396), một PR cho cả W1.
- Gói mới: `web/shared`, `web/api`, `web/ai-gateway`, `web/bridge`, `web/app`, `web/deploy` (không phải gói).
- `engine/intake`: thêm `RelayLlmClient` (phát lại phiên phía máy chủ) và `ClaudeCodeCliClient` (chỉ cầu nối/CLI dùng).
- Migration Drizzle: `web/api/drizzle/0000_w1_init.sql` (bỏ qua prettier).

## Phiếu

| Phiếu | Nội dung | Trạng thái |
|---|---|---|
| T-0067 | CR-13, `web/shared` (DTO, lỗi, ma trận quyền, giao thức cầu nối), relay + claude-cli | xong |
| T-0068 | `gs-bridge` (127.0.0.1:47615, mã ghép đôi, Origin, `claude -p --json-schema`) | xong |
| T-0069 | api lõi: Google OIDC, lời mời, phiên cookie, quyền, kiểm toán | xong |
| T-0070 | thư viện game, chat, tiếp nhận qua cầu nối, ghi sử dụng | xong |
| T-0071 | ai-gateway (Gemini ảnh, ElevenLabs âm; token dịch vụ, giới hạn rpm) | xong |
| T-0072 | app React, Compose + Caddy, quét khoá frontend | xong |

## Chạy thử cục bộ

- Không cần PostgreSQL: `DATABASE_URL=pglite:.data/pg` (xem `web/README.md`).
- E2E: `node web/app/e2e/intake-flow.e2e.mjs` (cần api + vite + gs-bridge chạy). Thêm `E2E_REAL_CLAUDE=1` để dùng Claude Code
  thật (không có thì cầu nối dùng claude giả trong `fixtures.json`).

## Việc còn lại

- m1: thử Claude Code thật qua gs-bridge trên máy Huy (rủi ro: từ khoá JSON Schema bị `--json-schema` từ chối).
- m2: Google OAuth client + tên miền + Compose trên máy chủ poc (có thể làm đầu W2).
- m3: Huy duyệt CR-13; mở: OIT-W1-01 đóng gói cầu nối, OIT-W1-02 điều khoản thương mại, OIT-W1-03 OAuth + tên miền.
- Mang theo: số A56 4 tier ở `/gamestudio-e8/` (c5 của G-E8).
