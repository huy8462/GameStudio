# CR-17: Nhập gói game do engine dựng, trạng thái brief khi nhập, bỏ bake lần đầu

| Mục | Nội dung |
|---|---|
| Mã | CR-17 |
| Yêu cầu | Lỗi phát hiện khi làm G-W4 m1 (T-0096); luật CLAUDE.md số 2 |
| Trạng thái | **Chờ Huy duyệt** (duyệt cùng G-W4, CR-16) |
| Người soạn | Claude, 10/12/2026 |
| Phiếu | T-0096, T-0097 |

## 1. Lệch có chủ đích (đề xuất ghi vào tài liệu như mã đang làm)

1. **SRS-04 §6.1 (provenance của asset nhập).** Tài liệu chỉ nêu `<tệp>.provenance.json` cạnh mỗi tệp. Engine tự ghi
   `assets/<loại>/<id>/v<n>/*` + `assets/provenance/<id>@<n>.json` + `assets/registry.json` (license). Mã nhận cả hai
   bố cục; `registry.json` và `assets/provenance/*` không tính là asset. Áp cho `engine import` và nhập gói trên Web.
2. **PSC-WEB-22 / FR-WEB-67 (brief trong gói).** Trước: api băm lại `brief.json` thô và so với `hash.txt`, lệch với
   PSC-INT-09 (băm brief + initData lúc xác nhận, không tính lại được sau khi dữ liệu đổi). Nay: `hash.txt` đúng dạng
   `sha256:<64 hex>` = DaXacNhan, cùng luật `engine build` (DDD-01 §4, guards.briefStatus).
3. **PSC-WEB-03 bước 5 / NFR-WEB-08 (đường nhanh bỏ bake).** Bỏ `lighting.bake` khi game chưa có bake nào làm packager
   thiếu đầu vào (thoát 4). Worker chỉ giữ `--skip-bake` khi chỉ mục cache đã có `lighting.bake` của zone; không có thì
   build kèm bake. Bản chơi đầu tiên vì thế chậm hơn (thử trên máy Huy: khoảng 10 phút) cho tới khi có bake nhanh/tạm.

4. **PSC-WEB-03 / PSC-WEB-10 (thư mục game của job).** Tài liệu chỉ nêu data/ + brief/ từ snapshot. Game nhập từ
   engine cần cả `assets/registry.json`, `assets/provenance/` và tệp asset theo thư mục trong registry
   (`<loại>/<id>/v<n>/`). Nhập gói giữ registry + provenance ở `private/assets/<gameId>/_meta/`; worker dựng lại
   `assets/` trước mọi lệnh engine; export giữ bố cục engine. Đường trong registry khác dạng `<loại>/<id>/v<n>` bị bỏ
   qua (NFR-WEB-09). Asset dùng chung từ game khác (asset_usages) chưa được chép vào build: để W5.

## 2. Bổ sung không đổi yêu cầu

- api chạy cục bộ (PUBLIC_ORIGIN localhost/127.0.0.1) nghe 127.0.0.1, biến HOST ghi đè (NFR-WEB-09: đăng nhập dev không
  lộ ra mạng). Vite dev proxy thêm `/p/`, `/play/`.

## 3. Sửa tài liệu khi duyệt

SRS-04 §6.1 (mục 1), DDD-08 PSC-WEB-22 (mục 2), DDD-08 PSC-WEB-03 + ghi chú NFR-WEB-08 (mục 3), DDD-08 PSC-WEB-03,
10 (mục 4).
