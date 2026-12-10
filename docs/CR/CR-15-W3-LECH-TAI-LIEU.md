# CR-15: Lệch tài liệu ở W3 Web Studio (editor, khoá sửa, đề xuất thay đổi, chế độ biên tập trong player)

| Mục | Nội dung |
|---|---|
| Mã | CR-15 |
| Yêu cầu | Mã W3 (T-0081…T-0088) lệch SRS-01, 05, 06, 07, 08, DDD-04, DDD-08, UIUX ở các điểm dưới; luật CLAUDE.md số 2 |
| Trạng thái | **Chờ Huy duyệt** (duyệt cùng G-W3) |
| Người soạn | Claude, 09/12/2026 |
| Dựa trên | CR-13 (cầu nối Claude Code), CR-14, ADR-035, ADR-039 (đều chưa duyệt; đổi thì chỉnh theo) |
| Phiếu | T-0081…T-0088 |

## 1. Lệch có chủ đích (đề xuất ghi vào tài liệu như mã đang làm)

| # | Tài liệu đã duyệt | Mã W3 | Lý do |
|---|---|---|---|
| 1 | FR-WEB-24: lấy khoá là thao tác riêng | `PATCH /data` tự nhận khoá khi trống; khoá người khác → 423 ERR-WEB-06 kèm tên. Chủ game lấy quyền: người đang giữ có 10 s ân hạn để xả lưu | Người dùng không phải bấm "Sửa" |
| 2 | FR-WEB-27, 31: gộp 60 s | Gộp khi cùng người, nguồn `editor`, < 60 s từ mốc trước, mốc trước không phải mốc 1 và chưa có job build dùng nó | Không đổi mốc đã build |
| 3 | FR-INT-23, 24: hai bước phân loại rồi đề xuất | Một lượt `claude -p` (outputSchema `propose/1`) trả `kind: hoi | doi` + thao tác; ngữ cảnh chọn lọc ≤ 90 nghìn ký tự | Một lượt thay hai, nhanh hơn, cùng kiểm schema ở máy chủ |
| 4 | FR-INT-33: mở rộng ghi vào brief | Duyệt đề xuất có `briefUpdate` tạo brief vN+1: thay đổi lớn → `ChoXacNhan`, còn lại `DaXacNhan` (bản trước → `ThayThe`) | Giữ một nguồn sự thật cho brief |
| 5 | FR-AST-34: bảng duyệt asset dùng job asset | Bảng `assets` theo game; đăng ký asset (`registerAssets`) là hàm dịch vụ; job loại `asset` vẫn chưa có (CR-14 mục 8) | Job asset cần generator chạy trong worker (W4) |
| 6 | FR-WEB-26: ≥ 50 bước | 100 bước, trong phiên trang | Rộng hơn yêu cầu |
| 7 | FR-WEB-21: tô viền đối tượng chọn | Vòng đánh dấu dưới chân đối tượng (LineRenderer URP Unlit); cây đối tượng tô dòng chọn | Viền cần pass render riêng, tốn draw call trên A56 |
| 8 | FR-WEB-23: vật thả hiện ngay | Hộp proxy tại vị trí thả tới khi build xong (PSC-WEB-13); mô hình thật sau build zone | Bố trí dựng ở bước placement |
| 9 | FR-CHR-43: số lượng min–max, vẽ vùng cho đàn | Một số `count` + tâm `around` + `radiusM` lấy từ đa giác chọn (schema animal/1 hiện có) | Không đổi schema spawn |
| 10 | FR-CHR-42: mẫu hành vi dạng đồ thị (SCR-CHR-03) | Lịch trình theo giờ + đường tuần tra; đồ thị hành vi để sau (chưa có schema) | Ngoài phạm vi W3 |
| 11 | FR-CBT-28, SCH-CBT-02 | Thêm khối `combat` (hp, atk, def, range, attackInterval, moveSpeedCombat, regenPerS, fleeHpRatio, weapon, lootTable) và `invulnerable` vào schema npc/1, animal/1 (tuỳ chọn, tương thích ngược). Runtime chiến đấu chưa có (module combat E sau) | Editor cần chỗ lưu |
| 12 | FR-DLG-30: tab Hồ sơ AI, Thử nói chuyện | Không áp dụng (ADR-035: NPC chỉ kịch bản tĩnh). FR-DLG-31 nháp cây thoại chạy bằng Claude Code qua cầu nối | Đề xuất bỏ FR-DLG-30 khỏi G-W3 |
| 13 | IF-RTM-04 `applyRuntimeData(JSON Patch)` | Trang gửi nguyên giá trị tệp runtime `{files:{…}}`; player áp: `dialogue/*`, `entities/npc/*`, `entities/animals/*` (đè lên nguồn đóng gói, giữ model/parts/colors/baseSpeed/sounds, đặt lại từ seed). Khí quyển, hậu kỳ, game.json: báo `reload` (gs:applied) | Player không giữ bản dữ liệu gốc để vá |
| 14 | FR-CHR-44: áp nóng ≤ 2 s | Đổi số cá thể, loài mới hoặc mô hình mới cần build (trả reload); thời gian ≤ 2 s chưa đo (m3) | Sinh cá thể mới cần nạp glb |
| 15 | Ngân sách FR-WEB-28 | Ước lượng ở web: vật đặt tay tối đa 400 ở tier Vừa (PLACED_OBJECTS_VUA), NPC/động vật theo bảng ngân sách nhân vật | Chưa có số chuẩn trong TSD; đề xuất 400 |
| 16 | AC-08-02, BO-09 phần thời gian | Chưa đo (cần máy chủ poc và game nhỏ thật) | m3 |

## 2. Việc để sau

- Đồ thị hành vi NPC (SCR-CHR-03), job loại `asset` (W4), áp nóng khí quyển/hậu kỳ trong player.
- Chiến đấu runtime dùng khối `combat` mới.
