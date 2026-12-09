# CR-12: Gom lệch tài liệu E8 (T-0065, T-0066) và dời game thứ hai

| Mục | Nội dung |
|---|---|
| Mã | CR-12 |
| Yêu cầu | Huy chọn "Chờ có Web Studio" cho game thứ hai (09/12/2026); làm trọn giai đoạn, duyệt một lần |
| Trạng thái | **Đã duyệt và đã áp** (Huy duyệt 09/12/2026) |
| Người soạn | Claude, 09/12/2026 |
| ADR kèm | Không |

## 1. Lý do

BRD-00 §E8 và SRS-00 §4.3 đặt đích G-E8 là "game thứ hai trên Web Studio" (BO-01, 02, 03, 09). Web Studio (W1–W4) chưa có
gói nào. Huy chọn để game thứ hai tới khi có Web Studio. E8 còn: điều kiện G-E7 (T-0065), hướng dẫn làm game mới (T-0066).

## 2. Thay đổi đề xuất

| Tài liệu, chỗ | Thay đổi | Phiếu |
|---|---|---|
| SRS-00 §4.3 dòng E8, BRD-00 §E8 (bảng pha), BRD-00 §BO-01, 02, 03 cột cổng | **[Dời]** game thứ hai và đo BO-01, BO-02 (`tokens.csv`), BO-03 phần E8 sang cổng cuối W (đề xuất G-W4, sau khi có xuất bản); G-E8 = điều kiện G-E7 + tài liệu làm game mới | Huy chọn 09/12 |
| SRS-09 NFR-DEV-01 (`tokens.csv` ở G-E8) | **[Dời]** cùng cổng trên | |
| DDD-05 MOD-CHR-10 | **[Mã]** bỏ ghi chú "Hoãn: chưa cập nhật khi vật visibleIf hiện ra": `NavService.ColliderToggled` → `NavMeshZoneBuilder.SetSource` thêm/bớt nguồn collider, `NavTileQueue.Invalidate` dựng lại ô chạm (lề 4 m) bằng một lần gọi với bao đã dựng | T-0065 |
| DDD-05 PSC-CHR-07 | **[Mã]** nguồn NavMesh đồ bố trí theo trạng thái `visibleIf` lúc nạp (đánh giá trước `PendingLoads = 0`); hết đua với khung đầu (nguyên nhân bot lệch 3 m) | T-0065 |
| DDD-02 MOD-WLD-15 (đồ bố trí) | **[Mã]** `visibleIf` đánh giá ngay lúc nạp; hiện/ẩn báo NavMesh | T-0065 |
| DDD-04 (GameState, lưu) | **[Mã]** `GameState.Touch()`; `SaveSystem.Restore` gọi để visibleIf, HUD và NavMesh cập nhật ngay sau khi nạp bản lưu | T-0065 |
| DDD-04 (QA) | **[Mã]** `QaProbe` (chỉ `mode=test`): `setflag:<cờ>`, `navprobe:x0,z0,x1,z1` qua UiCommand; `engine/unity/dev/probe-visibleif.mjs`; bot/1 thêm `navSources`, `navRebuilds` | T-0065 |

## 3. Tác động

Không đổi công nghệ, không đổi schema dữ liệu game. Truy vết: chạy lại `ddd-trace.py`, `srs-trace.py` khi áp.

## 4. Đã áp

Huy duyệt 09/12/2026 ("Gộp PR 2 và duyệt CR-12"). Tài liệu đã sửa, mỗi tài liệu có dòng lịch sử "CR-12 (Huy duyệt 09/12/2026)": BRD-00 1.3, SRS-00 1.6, SRS-09 1.5, DDD-02 1.8, DDD-04 1.10, DDD-05 1.7.
