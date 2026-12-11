# Bàn giao W2 (cập nhật 10/12/2026: PR 4 đã gộp; CR-14, ADR-039 đã duyệt và áp; G-W2 còn m2, m3)

Đọc kèm: `docs/gates/G-W2.md`, `docs/CR/CR-14-W2-LECH-TAI-LIEU.md`, `docs/ADR/ADR-039-hang-doi-bang-jobs.md` (đã
duyệt 10/12), phiếu `docs/tickets/T-0073…T-0080.md`, `web/README.md`, `web/worker/README.md`, `web/deploy/README.md`.

## Trạng thái repo

- Nhánh `claude/project-thread-r54d7j`, dựng trên nhánh W1 (`claude/project-thread-jl53xz`, PR 3 chưa gộp). Một PR cho cả W2;
  gộp PR 3 trước rồi PR W2 (PR W2 gồm cả commit W1).
- Gói mới `web/worker`; `engine/cli` xuất thêm `@gamestudio/cli/lib`. Migration `web/api/drizzle/0001_w2_jobs.sql`.
- Unity: `Bridge/EditorBridgeReceiver.cs`, `Tests/EditorBridgeTests.cs`, `BootOptions.zone`, mẫu WebGL nhận `zone`, `?perfpost=`.
  Chưa chạy test EditMode/build WebGL (cần máy Huy).

## Phiếu

| Phiếu | Nội dung |
|---|---|
| T-0073 | lược đồ W2, kho đối tượng (ObjectStore) |
| T-0074 | hàng đợi trên bảng `jobs` + worker gọi `engine` (ADR-039) |
| T-0075 | phiên bản: mốc, khác biệt, khôi phục, đặt tên |
| T-0076 | hạn mức (job, dung lượng, số game, AI ở ai-gateway), thông báo |
| T-0077 | tiến độ, Đang dở/Làm tiếp, build phần thay đổi, nâng cấp, job build nhanh sau xác nhận brief |
| T-0078 | quản trị vận hành |
| T-0079 | xem trước Unity nhúng, QR/token điện thoại, số đo sống |
| T-0080 | giao diện W2, Compose + worker, Caddy COOP/COEP, sao lưu |

## Chạy thử cục bộ

- `pnpm -r --if-present run build` trước khi `pnpm vitest run web` (gói workspace đọc từ dist).
- api cục bộ có worker cùng tiến trình: thêm `GS_INPROC_WORKER=1 GS_OBJECTS_DIR=.data/objects` (xem `web/README.md`);
  player đặt ở `.data/objects/public/engine/0.1.0/`.

## Việc còn lại (mang sang W3)

- Cổng: m1 đạt (EditMode 109/109, build 9,28 MB, 10/12), m4 đạt (CR-14, ADR-039 đã áp). Còn m2 máy chủ poc + OAuth + tên
  miền + dựng `Dockerfile.worker`, m3 đích trên web + A56 (cần Studio mở ra ngoài, tức m2).
- W3 nhận: bay tự do/chế độ biên tập (MOD-RTM-16), gộp mốc 60 s + khoá sửa, đề xuất `ChoDuyet/HetHan`, job `asset`.
- W4 nhận: `publish`/`export`/`import`, `share_links`, `publications`, cảnh báo `link_open_long`.
- OIT-W2-04: SSE chưa giới hạn kết nối/người, chưa đóng khi khoá tài khoản.
