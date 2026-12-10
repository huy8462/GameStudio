# @gamestudio/web-bridge (`gs-bridge`)

Cầu nối cục bộ giữa Web Studio và Claude Code trên máy người dùng (ADR-035 mục 5; CR-13 IF-WEB-07).

- Chỉ nghe `127.0.0.1` (mặc định cổng 47615); kiểm `Host` và `Origin` (danh sách `--origin`).
- Ghép đôi: mã 8 ký tự in ở cửa sổ cầu nối (10 phút); trình duyệt đổi lấy token, tệp chỉ giữ SHA-256 của token.
- `POST /v1/run` nhận yêu cầu `intake-handoff/1`, chạy `claude -p --output-format json --json-schema …` không công cụ,
  không lưu phiên, trong thư mục tạm; trả `structured_output` + usage.
- Không nhận, lưu hay chuyển tiếp thông tin đăng nhập Claude; Claude Code dùng phiên đăng nhập của chính người dùng.

```
node web/bridge/dist/main.js --origin https://studio.example [--port 47615] [--model sonnet] [--claude <đường dẫn>]
node web/bridge/dist/main.js --unpair
```

Yêu cầu: Node 24, Claude Code bản gốc (Windows: `claude.exe`), đã chạy `claude` một lần để đăng nhập.
