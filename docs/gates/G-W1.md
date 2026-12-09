---
gate: G-W1
date: 2026-12-09
autoChecks:
  - { id: c1, result: dat, evidence: "web/api/src/auth.test.ts (11), permissions.test.ts: 11 route theo game × 6 vai khớp can(); AC-08-01 → /login?err=ERR-WEB-01 + login_denied; AC-08-05 → 403 ERR-WEB-04" }
  - { id: c2, result: dat, evidence: "intake.test.ts: thư viện lọc mine/shared/archived/trash, lưu trữ/xoá/khôi phục/nhân bản; chat phân trang + tìm tsv; hỏi đáp qua relay" }
  - { id: c3, result: dat, evidence: "web/app/e2e/intake-flow.e2e.mjs: Chromium thật + api trên postgres:17 + gs-bridge (claude giả): đăng nhập → ghép đôi → mô tả → 1 câu hỏi → mặc định → brief → game lang-chai-hoang-hon v1" }
  - { id: c4, result: dat, evidence: "web/ai-gateway/src/server.test.ts (4): token dịch vụ, configured có/không, rpm 2 → lần 3 429, usage_records, lỗi nhà cung cấp lọc, /internal/llm 404" }
  - { id: c5, result: dat, evidence: "scan-keys: 3 tệp, 0 mẫu; CSRF Origin test; Caddyfile HSTS + CSP script-src 'self'; không child_process/eval ở api/gateway/app, không innerHTML; audit: login, login_denied, invite, invite_cancel, user_lock, role_change, game_delete, game_restore, game_duplicate, game_archive, member_change, config_change, game_create" }
  - { id: c6, result: dat, evidence: "lint 0 lỗi; tsc gốc + web/app sạch; depcruise 0 vi phạm (thêm luật server-no-claude-cli, app-only-shared); vitest web + intake 75/75; pnpm test toàn repo 607 đạt, 6 lỗi môi trường cloud có từ trước (không có ktx/python bước build), không liên quan W1" }
manualChecks:
  - { id: m1, desc: "Claude Code thật qua gs-bridge trên máy Huy" }
  - { id: m2, desc: "Compose trên máy chủ poc + Google OAuth + tên miền" }
  - { id: m3, desc: "Duyệt CR-13" }
risks:
  - "Schema intake chưa thử với --json-schema của Claude Code thật (m1): nếu Claude Code từ chối từ khoá nào của JSON Schema 2020-12, cầu nối báo BRG_CLAUDE_FAILED; sửa ở phiếu nhỏ."
  - "Ảnh Docker chưa dựng được trong môi trường thử (Docker Hub 429, mạng container không qua proxy); api + gateway chạy thẳng trên postgres:17-alpine đã đạt."
  - "Chrome có thể hỏi quyền 'truy cập mạng cục bộ' khi trang https gọi 127.0.0.1 (Local Network Access): người dùng bấm Cho phép một lần."
proposal: "Đề xuất QUA G-W1 khi m1 đạt và Huy duyệt CR-13; m2 có thể làm đầu W2."
status: cho_huy
---

# Báo cáo cổng G-W1 (chờ Huy)

Đích (SRS-00 §4.3, BRD-00): FR-WEB-01…05, 08…11, 42, 43, 46, 47, 49; SRS-01 qua web; FR-DEV-06; AC-08-01, 05; quét
frontend không có khoá. "Tạo được game mới từ chat; khoá API không lộ". Theo ADR-035, chat + intake đi qua cầu nối Claude
Code trên máy người dùng thay vì ai-gateway (CR-13).

## Phiếu W1

T-0067 (CR-13, web/shared, RelayLlmClient + ClaudeCodeCliClient), T-0068 (gs-bridge), T-0069 (api lõi: đăng nhập, lời mời,
phiên, quyền, kiểm toán), T-0070 (thư viện, chat, tiếp nhận, sử dụng), T-0071 (ai-gateway), T-0072 (app, Compose, Caddy).

## Rà soát bảo mật ngắn (FR-DEV-06)

- Phiên: cookie `gs_sid` HttpOnly, SameSite=Lax, Secure (trừ localhost); CSDL chỉ giữ SHA-256; hạn 7 ngày, nhàn rỗi 12 giờ;
  khoá tài khoản thu hồi mọi phiên và xoá đệm.
- OIDC: PKCE S256 + state + nonce (openid-client kiểm iss/aud/exp/nonce); trạng thái giữ ở máy chủ, cookie chỉ id ngẫu nhiên;
  chỉ email `email_verified` và có lời mời. Đăng nhập thử chỉ bật khi PUBLIC_ORIGIN là localhost và GS_DEV_LOGIN=1.
- Quyền: mọi route khai báo `action` (thiếu → không khởi động); không thành viên → 404 (không lộ tồn tại); quản trị không
  thành viên chỉ đọc; danh sách luôn JOIN game_members của người gọi.
- CSRF: phương thức ghi bắt buộc Origin = PUBLIC_ORIGIN. XSS: React text node, không innerHTML; CSP không inline script.
- Bí mật: khoá Gemini/ElevenLabs chỉ ở env của ai-gateway; api/app không có khoá; cấu hình AI từ chối trường khoá.
- Cầu nối: chỉ 127.0.0.1, kiểm Host + Origin, mã ghép đôi + token băm theo Origin, một lời gọi một lúc, Claude Code không
  công cụ, không lưu phiên, không log nội dung; máy chủ không nhận thông tin đăng nhập Claude (luật depcruise
  `server-no-claude-cli`).
- Dữ liệu từ cầu nối do người dùng gửi: kiểm `outputSchema` trước khi dùng; usage bị kẹp số (không tin chi phí âm/vô lý).
- Còn lại (W2): giới hạn tần suất api theo tiến trình; chưa có `NOTIFY gs_auth` cho nhiều tiến trình.

## Việc cần Huy

1. m1: trên máy Huy chạy api + app cục bộ (hướng dẫn `docs/handoff-w1.md`), `gs-bridge --origin http://localhost:5173`,
   tạo một game từ mô tả bằng Claude Code thật.
2. m3: duyệt CR-13.
3. m2 (có thể đầu W2): tạo Google OAuth client, chọn tên miền Web Studio, chạy Compose trên máy chủ.
