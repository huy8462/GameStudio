# ADR-039: Hàng đợi job nằm ngay trên bảng `jobs`, tiến độ SSE đọc `events_outbox` theo nhịp

| Mục | Nội dung |
|---|---|
| Mã | ADR-039 |
| Trạng thái | Đã chốt (Huy, 10/12/2026: "Làm luôn cho ca 4 việc trên", gồm duyệt CR-14 và ADR-039) |
| Ngày | 09/12/2026 |
| Người chốt | Huy |
| Nguồn | W2 (T-0074), CR-14, DDD-08 MOD-WEB-19, 29, 33; PSC-WEB-03, 15 |
| Thay thế | ADR-028 phần "hàng đợi pg-boss" và "tiến độ qua `LISTEN/NOTIFY` → SSE". Fastify, PostgreSQL 17, Drizzle giữ nguyên |

## Bối cảnh và lý do
Bảng `jobs` (TBL-WEB-14) đã giữ trạng thái, ưu tiên, tiến độ, người tạo, `singletonKey` để hiện trên giao diện. Dùng pg-boss thì
mỗi job nằm ở hai nơi (bảng `jobs` + bảng của pg-boss), phải đồng bộ trạng thái huỷ/thử lại/hết hạn ở cả hai. Quy mô đích
≤ 20 người, ≤ 5 job đồng thời (ADR-028), một worker. Test dùng PGlite: pg-boss và `LISTEN` không chạy trên PGlite, nên phần
hàng đợi không kiểm được bằng test nhanh.

## Quyết định
1. Worker nhận job bằng `UPDATE jobs … WHERE id = (SELECT id FROM jobs WHERE status='Cho' AND run_after <= now() AND type = ANY($loai)
   ORDER BY priority DESC, created_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`. Cột mới: `run_after`, `lease_until`
   (thuê 120 s, gia hạn mỗi 30 s; hết hạn thì job về `Cho` sau 30 s), `attempt`, `cancel_requested`, `worker_id`.
2. Một job cùng đầu vào chỉ có một bản đang chờ/chạy: chỉ mục duy nhất `jobs_singleton_active` trên `singleton_key`
   khi `status in ('Cho','DangChay')`.
3. Thử lại lỗi môi trường sau 30 s rồi 120 s (đặt `run_after`); lỗi dữ liệu không thử lại.
4. Sự kiện ghi `events_outbox` trong cùng giao dịch. SSE `/api/events` đọc outbox theo `id > Last-Event-ID` mỗi 1 s
   (`?poll=1` trả JSON cho client không giữ kết nối). Dọn outbox > 1 giờ trong lượt dọn của worker.
5. Lịch (dọn thùng rác 30 ngày bằng job `purge`, dọn outbox, quét lease) chạy trong vòng `housekeeping` của worker, không cần cron riêng.

## Hệ quả
- Không thêm gói pg-boss; một nguồn sự thật cho trạng thái job; test toàn bộ trên PGlite (web/worker/src/worker.test.ts).
- SSE trễ tối đa ~1 s (đủ cho NFR tiến độ ≤ 2 s). Mỗi kết nối SSE một truy vấn/giây: 20 người ổn; nhiều hơn thì gom một vòng đọc chung.
- Khi cần nhiều worker: cơ chế `SKIP LOCKED` + `lease_until` đã hỗ trợ, chỉ thêm tiến trình.

## Phương án đã loại
- **pg-boss như ADR-028:** trạng thái ở hai nơi, không test được trên PGlite.
- **`LISTEN/NOTIFY`:** cần kết nối riêng giữ lâu, không có trên PGlite; nhịp 1 s đơn giản hơn ở quy mô này.
- **Redis + BullMQ:** thêm dịch vụ (đã loại ở ADR-028).
