# CR-16: Lệch tài liệu ở W4 Web Studio (xuất bản, link chơi thử, chia sẻ, kho asset, xuất/nhập gói, JSON thô, môi trường)

| Mục | Nội dung |
|---|---|
| Mã | CR-16 |
| Yêu cầu | Mã W4 (T-0089…T-0095) lệch SRS-01, 02, 03, 08, DDD-03, DDD-08, UIUX ở các điểm dưới; luật CLAUDE.md số 2 |
| Trạng thái | **Chờ Huy duyệt** (duyệt cùng G-W4) |
| Người soạn | Claude, 10/12/2026 |
| Dựa trên | CR-13, CR-14, CR-15, ADR-035, ADR-039 (chưa duyệt; đổi thì chỉnh theo) |
| Phiếu | T-0089…T-0095 |

## 1. Lệch có chủ đích (đề xuất ghi vào tài liệu như mã đang làm)

| # | Tài liệu đã duyệt | Mã W4 | Lý do |
|---|---|---|---|
| 1 | PSC-WEB-09: Caddy `forward_auth` cho `/play/*` | Api phục vụ `/play/<publicId>/*` (như CR-14 cho xem trước); chỉ tệp dữ liệu gói, chặn `.html/.js/.css/.svg/.xml` | Một tiến trình, không cần cấu hình Caddy riêng; chặn XSS cùng nguồn |
| 2 | TBL-WEB-17 `publications` | Thêm `job_id`, `qa jsonb`, `confirmed_at`, `credits jsonb`; `public_id` là ULID của thư mục bất biến | Lưu kết quả QA nhẹ, xác nhận bản "chưa đạt" (EP-WEB-29), credit |
| 3 | FR-WEB-37 "xuất bản chạy QA mức nhẹ" | Job publish chạy `engine qa --visual` sau `engine publish`; QA không chạy được (thiếu player) → `chua_chay`, tính là **chưa đạt** | An toàn: không gắn "đạt" khi chưa kiểm |
| 4 | FR-AST-30 credit trong bản | Credit dựng ở api từ asset dùng trong dữ liệu (`asset:<id>@<v>`) + OSM khi `world.source` real/mixed, ghi `credits.json` cạnh `publish.json` | Packager hiện để `credits: []` |
| 5 | PSC-WEB-09 publishJob: thư mục `publish/` | Worker khôi phục bản trước từ `private/publish/<gameId>/<n>/` (publish.json + ảnh dữ liệu nguồn) để engine tính `changes` và số n+1; ảnh dữ liệu nguồn KHÔNG công khai | Thư mục game của worker là tạm |
| 6 | EP-WEB-31 `requireLogin` không phiên → 302 `/login?next=` | 302 `/?next=/p/<token>#/login`; SPA giữ `next` trong sessionStorage, quay lại sau đăng nhập (chỉ nhận `/p/<22 ký tự>`) | SPA định tuyến hash; OIDC callback về `/` |
| 7 | EP-WEB-28 chỉ `PUT members` | Thêm `GET /api/games/:id/members`, `GET /api/users/lookup?email=` (khớp tuyệt đối, người dùng HoatDong) | Giao diện cần danh sách + chọn người |
| 8 | TBL-WEB-16/DDD-03 kho asset chung | Giữ bảng `assets` theo game (CR-15) + bảng `asset_usages` (game dùng asset của game khác); thêm cột `tags`, `object_key`, `sha256`, `replacement_ref`; trạng thái `NgungDung`; xoá/Ngừng dùng qua `DELETE|POST /api/assets/:owner/:assetId/:version[/deprecate]` | Không nhân bản tệp (FR-AST-37) |
| 9 | EP-WEB-53 validate qua job `import mode=check` | Api kiểm ngay (đồng bộ) bằng `readSource` + `checkImport` xuất từ `@gamestudio/cli/lib` (cùng mã `engine import`), không job | Kiểm chỉ đọc, nhanh; một đường kiểm duy nhất |
| 10 | PSC-WEB-10 import: "asset trùng sha256 → dùng lại" | Chưa gộp theo sha256 (lưu `sha256` để làm sau); asset gói đặt ở `private/assets/<gameId>/<assetId>/<v>/` | Để W sau |
| 11 | FR-WEB-67 "hệ thống sinh brief nháp" | Game nhập chưa có brief → bảng Tiến độ có nút **Suy brief nháp**: phiên `reverseBrief` qua cầu nối Claude Code (ADR-035, CR-13), xác nhận nối brief vào game (n kế tiếp) | Máy chủ không gọi Claude |
| 12 | `manifest-goi.json` (FR-WEB-34) | Thêm vào `TOP_FILES` của `engine import` (CLI nhập lại gói web); web bỏ tệp này trước `checkImport` sau khi kiểm sha256 | Gói xuất nhập lại được bằng CLI |
| 13 | FR-WEB-29 JSON thô "đồng bộ hai chiều" | Một tệp mỗi lần; Áp dụng = một OpGroup thay cả tệp (hoàn tác, lưu, áp nóng như editor); văn bản nạp lại khi dữ liệu đổi mà chưa sửa | Đơn giản, cùng đường lưu |
| 14 | FR-WLD-36 form môi trường | Trường lấy theo schema hiện có (world/1, palette/1). Nước/thực vật: chỉnh phần tử đầu (`water/0`, `vegetation/0`); bầu trời: gió, tone mapping, bloom; thời điểm: chu kỳ ngày đêm, giờ mốc đầu | Schema chưa có tham số mây/sương chi tiết |
| 15 | FR-WLD-38 áp nóng ≤ 2 s cho `runtime` | Trường runtime (gió, hậu kỳ, ngày đêm) ghi vào world.json; player áp nóng world.json chưa có (CR-15 mục 13: báo reload) | Cần mã C# W sau |
| 16 | FR-WEB-56 thống kê hội thoại AI | **Không áp dụng** (ADR-035: NPC chỉ kịch bản tĩnh, không có lượt AI) | Đề xuất bỏ khỏi G-W4 |
| 17 | Giới hạn `public` 30/phút cho tệp tĩnh | `/play/*`, `/engine/*` dùng nhóm `read` (600/IP); `/p/` giữ `public` | Player tải nhiều tệp một lần |
| 18 | EP-WEB-22, 23 job `asset` (nhập URL, forge) | Chưa làm (CR-14 mục 8, CR-15 mục 5 vẫn mở) | Cần generator trong worker và ảnh worker đã build |

## 2. Sửa tài liệu khi duyệt

SRS-08 (FR-WEB-29, 36, 37, 56, 67; EP-WEB-28 bổ sung), SRS-02 (FR-WLD-36 danh sách trường), SRS-03 (FR-AST-30 nơi dựng credit),
DDD-08 (TBL-WEB-17 cột thêm, PSC-WEB-09 `/play` qua api, PSC-WEB-22 kiểm đồng bộ), DDD-03 (TBL-AST-03 rút gọn), UIUX-02
SCR-WEB-09 (tab "Chia sẻ & xuất bản" trong không gian game), SCR-WLD-01.
