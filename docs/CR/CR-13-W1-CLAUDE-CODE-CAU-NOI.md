# CR-13: Web Studio W1 theo ADR-035 (Claude Code qua cầu nối cục bộ) và lệch tài liệu W1

| Mục | Nội dung |
|---|---|
| Mã | CR-13 |
| Yêu cầu | ADR-035 "Hệ quả": change request khi bắt đầu W1 cho SRS-01, 07, 08, 09; TSD-00, 01, 07, 08; DDD-01, 07, 08, 09; UIUX-02, 04 (BRD-07, 09 nếu cần). T-0012 mục A liệt kê chỗ lệch |
| Trạng thái | **Chờ Huy duyệt** (duyệt cùng G-W1) |
| Người soạn | Claude, 09/12/2026 |
| ADR kèm | Không (thiết kế mới nằm trong khuôn ADR-035 mục 5; công nghệ theo ADR-027…030) |
| Phiếu | T-0067…T-0072 |

## 1. Lý do

Tài liệu đã duyệt trước ADR-035 giả định máy chủ gọi API Claude: `ai-gateway` giữ khoá Claude, `GatewayLlmClient`,
`QuotaGuard`/ERR-INT-03, `costUsd`, cấu hình mô hình Claude ở SCR-WEB-13, hạn mức USD AI theo người dùng, hội thoại NPC AI.
ADR-035 bỏ toàn bộ phần đó: Claude Code chạy trên máy người dùng, nối với Web Studio qua chương trình cầu nối; máy chủ
không chạy Claude, không thấy thông tin đăng nhập. Mã W1 đã làm theo ADR-035; CR này đưa tài liệu khớp mã.

## 2. Thiết kế mới (đề xuất ghi vào DDD-08, TSD-08)

### 2.1 IF-WEB-07 Cầu nối cục bộ `gs-bridge` (`web/bridge`, MOD-WEB-38)

- Chạy trên máy người dùng: `gs-bridge --origin <địa chỉ Web Studio> [--port 47615] [--model sonnet]`. Chỉ nghe `127.0.0.1`.
- Kiểm `Host` ∈ {`127.0.0.1:<cổng>`, `localhost:<cổng>`} (chống DNS rebinding, 421); `Origin` phải nằm trong danh sách
  `--origin` (403, không trả CORS); preflight trả `Access-Control-Allow-Private-Network: true`.
- Ghép đôi: mã 8 ký tự in ra cửa sổ cầu nối, sống 10 phút, sai 5 lần đổi mã. `POST /v1/pair {code}` → token 32 byte (một
  lần); tệp `~/.gamestudio-bridge/pairing.json` chỉ lưu SHA-256 của token, gắn theo Origin. `--unpair` xoá hết.
- `GET /v1/status` → `{protocol:'gs-bridge/1', version, paired, claude:{installed, version}}`.
- `POST /v1/run` (Bearer token) nhận đúng dạng `intake-handoff/1` (như `req-<n>.json` của HandoffLlmClient, ảnh base64),
  chạy một lời gọi một lúc (429 khi bận), thư mục tạm riêng mỗi lời gọi rồi xoá:
  `claude -p --output-format json --json-schema <outputSchema> --model <m> --max-turns 3 --no-session-persistence
  --system-prompt-file system.txt --tools "" --permission-mode dontAsk --strict-mcp-config` (có ảnh: `--tools Read`,
  `--max-turns 6`). Không dùng `--bare` (bare không dùng đăng nhập gói của người dùng). Trả `{n, data: structured_output,
  usage: {model, inTokens, outTokens, cacheReadTokens, cacheWriteTokens, costUsd, latencyMs}}`.
- Lỗi: `BRG_ORIGIN`, `BRG_HOST`, `BRG_UNPAIRED`, `BRG_PAIR_CODE`, `BRG_BUSY`, `BRG_BAD_REQUEST`, `BRG_CLAUDE_MISSING`,
  `BRG_CLAUDE_AUTH` (chưa đăng nhập), `BRG_CLAUDE_FAILED`, `BRG_NO_OUTPUT`, `BRG_TIMEOUT` (mặc định 300 s).
- Nhật ký chỉ ghi task, n, kết quả, thời gian; không ghi lời nhắc, kết quả hay token.
- Danh sách công cụ cho phép (ADR-035 mục "cần định"): không công cụ nào; `Read` khi có ảnh (trong thư mục tạm).
- Cài và cập nhật ở W1: chạy từ repo (`pnpm --filter @gamestudio/web-bridge build && node web/bridge/dist/main.js`).
  Đóng gói tệp chạy một tệp và tự cập nhật: đề xuất W2 (OIT-W1-01).

### 2.2 Luồng relay (thay `GatewayLlmClient`)

- `@gamestudio/intake` thêm `RelayLlmClient` (lõi, không `node:*`): lời gọi thứ k có kết quả → kiểm `outputSchema` → dùng;
  chưa có → `HANDOFF_PENDING {n, request}`. Cùng cơ chế phát lại với `engine new-game`.
- `@gamestudio/intake/node` thêm `ClaudeCodeCliClient`, `runClaudeRequest`, `buildClaudeArgs`, `parseClaudeOutput`
  (dùng ở cầu nối; CLI có thể dùng sau với `--llm claude-cli`).
- `web/api` phát lại phiên mỗi yêu cầu; lời gọi chờ lưu ở bảng mới **TBL-WEB-37 `relay_calls`** `(scope, n)` PK, `owner_id`,
  `request jsonb`, `response jsonb null`, `created_at`, `answered_at`; `scope` = `intake:<sid>` hoặc `chat:<msgId>`.
- Endpoint mới: **EP-WEB-57** `POST /api/intake/{id}/relay` `{n, data, usage?}` → `IntakeStepView`; **EP-WEB-58**
  `POST /api/games/{id}/chat/{msgId}/relay` → `ChatReply`. Sai n/đã trả → 409 ERR-BRG-04; sai `outputSchema` → 422
  ERR-BRG-03 kèm `params.pending` để gửi lại.
- `IntakeStepView.status` thêm `ChoCauNoi` (máy chủ chờ trình duyệt chạy cầu nối). EP-WEB-04 nhận JSON `{text, images:
  [{name, mime, base64}]}` (≤ 5 ảnh png/jpg/webp ≤ 10 MB) thay multipart ở W1.
- Mã lỗi mới ERR-BRG-01 (chưa kết nối cầu nối), ERR-BRG-02 (Claude Code chưa cài/chưa đăng nhập), ERR-BRG-03, ERR-BRG-04.

### 2.3 Ghi sử dụng

`usage_records.service` thay `anthropic` bằng `claude-code` (cầu nối tự báo, ước tính phía client) và thêm cột
`self_paid bool` (true: chi phí thuộc tài khoản người dùng, không tính hạn mức máy chủ). Gemini/ElevenLabs do ai-gateway ghi
`self_paid=false`. EP-WEB-36 thêm `groupBy=service` và cột `selfPaidUsd`.

## 3. Thay đổi tài liệu đã duyệt

| Tài liệu, chỗ | Thay đổi |
|---|---|
| SRS-08 FR-WEB-11, FR-WEB-42, FR-WEB-43 | **[Sửa]** chat/intake gọi `game-intake` **qua cầu nối Claude Code trên máy người dùng**; cổng AI máy chủ chỉ Gemini/ElevenLabs; bỏ "mô hình mặc định theo loại việc" cho Claude ở FR-WEB-43 |
| SRS-08 ERR-WEB-05, hạn mức `aiUsdPerDay` (TBL-WEB-19, DTO-WEB-03) | **[Bỏ phần Claude]** hạn mức AI USD chỉ còn cho ảnh/âm thanh (W2); `Me.quota` bỏ `aiUsdPerDay`, `aiUsedToday` |
| SRS-08 thêm | **[Thêm]** ERR-BRG-01…04; yêu cầu "báo rõ khi chưa cài cầu nối hoặc chưa đăng nhập Claude Code" (ADR-035); trên điện thoại không chat AI |
| SRS-01 FR-INT-30, ERR-INT-03 | **[Bỏ]** QuotaGuard/hạn mức Claude máy chủ; **[Sửa]** FR-INT-29 lớp LLM: Handoff (CLI), Relay (web), ClaudeCodeCli (cầu nối) |
| SRS-07, TSD-07, DDD-07 | **[Bỏ]** hội thoại AI khi chơi (đã ghi ở ADR-035 mục 6): chunk `dialogue-ai`, EP-WEB-43, TBL-WEB-20 `dialogue_*`, `has_dialogue_ai`; giữ nháp thoại qua cầu nối |
| SRS-09 | **[Sửa]** "khoá API" chỉ còn Gemini/ElevenLabs; thêm luật cầu nối (không nhận/lưu/log thông tin đăng nhập Claude) |
| TSD-00 §2–3, §11 W1 | **[Sửa]** sơ đồ: trình duyệt ↔ `gs-bridge` (127.0.0.1) ↔ Claude Code; W1 "chat + intake qua cầu nối cục bộ" thay "qua ai-gateway" |
| TSD-01 IF-INT-03, TSD-08 IF-WEB-03, ALG-WEB-05, SCH-WEB-06/09 | **[Sửa]** như mục 2; thêm IF-WEB-07 |
| DDD-01 CFG-INT-01, `GatewayLlmClient`, `costUsd`, `--llm gateway` | **[Thay]** `RelayLlmClient` + `ClaudeCodeCliClient` (mục 2.2) |
| DDD-08 §2 MOD-WEB-26…28, §3.2, §4.2 TBL-WEB-21, 22, 24, §5 EP-WEB-40, 43 | **[Sửa]** ai-gateway bỏ `/internal/llm`, `providers/anthropic.ts`, `llm_calls`; `ai_config.provider` ∈ {gemini, elevenlabs}, bỏ cột giá token; thêm `/internal/configured`; thêm MOD-WEB-38 `web/bridge`, TBL-WEB-37, EP-WEB-57, 58 |
| DDD-09 | **[Sửa]** bỏ khoá Claude khỏi danh sách bí mật máy chủ |
| UIUX-02 WF-WEB-04, 05 (chat), UIUX-04 WF-WEB-12, 13 | **[Sửa]** huy hiệu trạng thái cầu nối, màn ghép đôi; trang cấu hình AI chỉ Gemini/ElevenLabs "đã cấu hình / chưa"; trang chi phí tách "tự trả" |
| BRD-07, BRD-09 | Không đổi mục tiêu; ghi chú ADR-035 đã đủ |

## 4. Lệch có chủ đích ở W1 (làm tiếp ở W2–W3)

| Chỗ | W1 | Đích |
|---|---|---|
| TBL-WEB-01 `email citext` | `text` chữ thường + unique | giữ (tương đương; PGlite test không có citext) |
| TBL-WEB-12 `tsv` | `to_tsvector('simple', lower(body))`, chưa `unaccent` | thêm unaccent ở W2 (chỉ PostgreSQL thật) |
| TBL-WEB-05/06 | `game_versions` lưu đầy đủ jsonb, chưa `game_heads`, patch, zstd, kho đối tượng | W2 (phiên bản, PSC-WEB-07) |
| EP-WEB-14 | chưa khoá sửa, chưa impact/SSE | W3 (PSC-WEB-06, 13) |
| PSC-WEB-01 | đệm phiên 30 s trong tiến trình, chưa `NOTIFY gs_auth` (W1 một tiến trình api) | W2 khi nhiều tiến trình |
| PSC-WEB-12 | giới hạn tần suất api trong bộ nhớ (đúng DDD); ai-gateway qua `rate_buckets` | giữ |
| MOD-WEB-20 | định tuyến hash tự viết, chưa TanStack Router/Query, chưa i18n `vi.json` | W2 |
| PSC-WEB-08 | chat W1: hỏi đáp; yêu cầu sửa chỉ ghi nhận (đề xuất thay đổi W3) | W3 |
| ai-gateway | SQL thuần (pg) trên bảng do api tạo (`drizzle/0000_w1_init.sql`) | giữ |
| EP-WEB-28 thành viên | có ở W1 để kiểm ma trận quyền | W4 hoàn thiện giao diện chia sẻ |

## 5. Mục mở

- **OIT-W1-01:** đóng gói `gs-bridge` (một tệp chạy, ký số, tự cập nhật) — đề xuất W2.
- **OIT-W1-02:** Huy xem và đồng ý Commercial Terms của Anthropic trước khi cho người khác dùng (ADR-035).
- **OIT-W1-03:** Google OAuth client (OIDC_CLIENT_ID/SECRET) và tên miền Web Studio trên máy chủ poc: cần Huy tạo/cấu hình.

## 6. Tác động

Không đổi công nghệ đã chốt. Truy vết: khi áp, chạy lại `srs-trace.py`, `tsd-trace.py`, `ddd-trace.py`, `uiux-trace.py`.
