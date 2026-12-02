# Bàn giao E7 (dừng giữa phiếu T-0061, 02/12/2026)

Luồng mới tiếp tục từ tệp này. Đọc kèm: `docs/gates/G-E6.md` (điều kiện), `docs/CR/CR-10-LECH-TAI-LIEU-E6.md`, `HANDOFF-API.md` (mục E6).

## Trạng thái repo

- `main` đã push tới `1384df2` (E6 xong, CR-10 đã áp). Commit E7 bên dưới **chưa push**.
- Game thử: `<scratchpad>/game-thu` của phiên cũ (tạm); bản đóng gói mới nhất ở `engine/unity/Build/stage-e6` (poc `gamestudio-e6`).
- Lệnh kiểm: `engine qa --bot --duration 600 --seed 1 --repeat 2 --player engine/unity/Build/player`, `engine qa --visual --player …` chạy trong thư mục game.

## E7: phạm vi (SRS-00 §4.3, BRD E7)

Tối ưu theo tier, game mẫu một zone hoàn chỉnh; BO-04 (≤ 120 draw call, ≤ 32 vật liệu, ~650k tam giác, ≥ 30 fps tier Vừa trên A56), BO-05 (chất lượng hình, visual regression ổn định), FR-CHR-22 (đám đông xa LOD thấp/impostor).

## Phiếu

| Phiếu | Nội dung | Trạng thái |
|---|---|---|
| T-0061 | Điều kiện G-E6 | **đang làm** (mã đã sửa, chưa có phiếu .md, chưa đo A56) |
| T-0062 | Tối ưu theo tier: số vật liệu ≤ 32, bộ nhớ, đo đủ 4 tier | mới bắt đầu: RenderStats ghi `materialsMax`, `usedMemMBMax`, `textureMemMBMax` (chưa build/thử) |
| T-0063 | Đám đông xa FR-CHR-22 (LOD thấp/impostor người, vật) | chưa |
| T-0064 | Game mẫu hoàn chỉnh một zone | chưa |
| — | JSON perf rút gọn cho Huy (Huy đồng ý 02/12): chỉ draw call, tam giác, fps avg/p5, frame max, NavMesh framesOver100Playing/frameMsMaxPlaying | chưa |
| — | Kiểm toàn repo, G-E7, CR-11, một yêu cầu gộp cho Huy | chưa |

## T-0061: đã sửa (cần build + đo lại)

1. **Tam giác đỉnh (A56 675k > 650k):** `VegetationSystem.Lod0For(tier)` Thấp 6, Vừa 8, Cao 12, Tối đa 16 m (trước 12 m mọi tier).
2. **NavMesh khựng lúc chơi (A56 2 khung 110 ms):** lát dựng Web 12,8 m = đúng một ô Recast (`NavSystem.DefaultSliceM`), trước 16 m chạm 2–4 ô.
3. **Bot kẹt:** NavMesh dựng sau khi bố trí nạp xong (`PendingLoads = 0`), nguồn lấy cả zone (`NavZoneSources.Collect`: collider đồ bố trí, bỏ người chơi và thân cây động) + hộp NotWalkable trên nước sâu > 1,2 m; bot né cục bộ ±70° khi 1 s không tiến. Thử chặn thân cây trên NavMesh: lưới lên 674k đỉnh, đã bỏ.
4. **Ảnh QA:** đồ vật bảng màu lấy mẫu Point (`PropMaterials`); baseline mới đã chấp nhận (lý do ghi trong baseline.json).

Kết quả cục bộ gần nhất (trước khi thêm né cục bộ): bot 600 s × 2 trùng, kẹt 3 lần cùng một điểm (−21,7; −111,2); visual 3 lần: 1/4 góc lệch 0,5–0,9 % mỗi lần (còn lại đạt). Một lượt build + bot + visual sau khi thêm né cục bộ đang chạy lúc dừng; luồng mới chạy lại.

Lỗi nhỏ biết trước: `NavZoneSources.AddWater` không đóng dải nước chạm mép phải zone.

## Việc cần tay Huy (gộp cuối E7)

Push; cho phép chép bản E7 lên poc; đo A56 (JSON rút gọn); chơi thử; duyệt G-E7 và CR-11.

## Lệch tài liệu tích luỹ cho CR-11

LOD0 cây theo tier (MOD-WLD-15); lát NavMesh 12,8 m, nguồn cả zone + nước sâu, chờ PendingLoads (MOD-CHR-10, PSC-CHR-07); bot né cục bộ (MOD-QA-03); RenderStats thêm số vật liệu/bộ nhớ (MOD-RTM-13); bảng màu Point (PSC-AST-05).
