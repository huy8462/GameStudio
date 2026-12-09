# @gamestudio/web-worker

Worker Web Studio W2 (MOD-WEB-21; DDD-08 §6, §10; ADR-039 thay phần pg-boss của ADR-028).

- Hàng đợi là bảng `jobs`: nhận việc bằng `FOR UPDATE SKIP LOCKED` theo `priority DESC, created_at`, có `run_after`,
  `lease_until` (thuê 120 s, gia hạn mỗi 30 s), `cancel_requested`. Hai khe: 1 nặng (build, bake), 1 nhẹ.
- Gọi `engine` bằng tiến trình con không qua shell (`commands.ts`). Mã thoát: 0/1 xong, 2/3/4 lỗi dữ liệu,
  130 hoặc huỷ là huỷ, còn lại lỗi môi trường (thử lại sau 30 s, 120 s). Huỷ: SIGTERM rồi SIGKILL sau 20 s.
- Tiến độ đọc từ dòng `[bước@zone] pct%`, ghi `events_outbox` để api phát SSE.
- Kết quả build: tải thư mục packager lên kho đối tượng `private/builds/<gameId>/<jobId>`; cache build giữ ở
  `private/cache/<gameId>/build` để build lần sau tăng dần.
- Nhịp `worker_status` mỗi 30 s; mỗi phút quét job mất lease, tạo job `purge` (thùng rác > 30 ngày), dọn outbox > 1 giờ.

Chạy: `DATABASE_URL=postgres://… GS_OBJECTS_DIR=/srv/gs-objects node web/worker/dist/main.js`.
Biến khác: `GS_WORK_DIR`, `GS_ENGINE_BIN`, `GS_WORKER_ID`, `GS_WORKER_HEAVY`, `GS_WORKER_LIGHT`.
Cục bộ với pglite: api đặt `GS_INPROC_WORKER=1`.

Test: `pnpm -r --if-present run build` rồi `pnpm vitest run web/worker` (dùng `src/fixtures/fake-engine.mjs`).
