# CR-11: Gom lệch tài liệu phát sinh ở E7 (T-0061…T-0064)

| Mục | Nội dung |
|---|---|
| Mã | CR-11 |
| Yêu cầu | Huy: làm trọn từng giai đoạn, duyệt một lần cuối giai đoạn |
| Trạng thái | **Đã duyệt và đã áp** (Huy duyệt 09/12/2026) |
| Người soạn | Claude, 08/12/2026 |
| ADR kèm | Không (thay đổi mức module và schema dữ liệu, không đổi công nghệ đã chốt) |

## 1. Lý do

E7 làm điều kiện G-E6 (tam giác, NavMesh lúc chơi, bot kẹt, ảnh QA), tối ưu theo tier, đám đông xa và game mẫu một zone theo mô tả sandbox khối vuông của Huy. Mã đi khác tài liệu ở các chỗ dưới. **[Mã]** sửa tài liệu theo mã; **[Hoãn]** phần chưa làm.

## 2. Thay đổi đề xuất

### DDD-02 (thế giới)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| MOD-WLD-15 | **[Mã]** LOD0 cây theo tier (Vừa 8 m), không cố định | T-0061 |
| MOD-WLD-06, PSC-WLD-06, SCH world | **[Mã]** `erosion.terraceM`: làm tròn độ cao xuống bội số m sau xói mòn (địa hình bậc khối); `terrain.erode` v2 | T-0064 |
| MOD-WLD-12, PSC-WLD-13 | **[Mã]** sửa lỗi từ E5: lightmap bị lật theo z ở player (PNG → KTX2 giữ hàng đầu = z lớn nhất, Unity lấy hàng đầu làm v = 0); player đảo v qua `_GsLmRect` (z1, −D). `lighting.bake` v5 bỏ vật `visibleIf` khỏi vật che | T-0064 |
| MOD-WLD-15 (đồ bố trí) | **[Mã]** sửa lỗi từ E4: vẽ instanced bỏ qua biến đổi node của glb lượng tử hoá nên vật lớn hơn ~1 m bị co lại; `TreeLod.Local` nhân vào ma trận | T-0064 |
| SCH world (`placedObject`) | **[Mã]** `visibleIf` (biểu thức GameState): vật đặt tay hiện và có va chạm khi đúng; `placement` v2 giữ id, visibleIf | T-0064 |

### DDD-03 (asset)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| PSC-AST-05 | **[Mã]** bảng màu vật liệu đồ bố trí chỉ mip 0, lọc Point (hết viền màu do mip trộn ô) | T-0061 |
| MOD-AST-07, FR-AST-07 | **[Mã]** họ generator `khoi` 1.1.0 (voxel: cay, da, quang, bui, tu-do; chỉ phát mặt lộ; 1 vật liệu) | T-0064 |
| MOD-AST-04, PSC-AST-03 | **[Mã]** generator khai báo `lodKeep`: LOD1/2 sao y LOD0 (simplify gộp hộp khối làm vật méo, co nhỏ) | T-0064 |
| PSC-AST-10 | **[Mã]** cubemap phản chiếu tạo đúng số mip đã ghi (trước: chuỗi mip đủ, mức cao rác); SH mốc giờ lấy sau khi HDRI nạp | T-0061 |

### DDD-04 (runtime, QA)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| MOD-RTM-13, DTO-RTM-08 | **[Mã]** JSON perf rút gọn `perf-gon/1` trên trang nạp (nút Đủ/Gọn, `?perffull=1`); số vật liệu tự đếm (`Perf/RenderStats.cs`) vì "Material Count" = 0 trên Web | T-0061, T-0062 |
| MOD-CHR-10, PSC-CHR-07 | **[Mã]** lát NavMesh Web 12,8 m (một ô Recast); dựng NavMesh cho đồ bố trí sau khi nạp xong, nguồn cả zone, chặn nước sâu | T-0061 |
| MOD-QA-03 | **[Mã]** bot né vật cản cục bộ (hết 4 điểm kẹt) | T-0061 |
| NFR-RTM-01 | **[Hoãn]** số đo 4 tier trên Galaxy A56: chờ Huy đo | T-0062 |

### DDD-05 (nhân vật, NPC, động vật)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| PSC-CHR-15, MOD-CHR-19, EP-CHR-02 | **[Mã]** đám đông xa = lưới tĩnh nướng dáng idle + `Graphics.RenderMeshInstanced` (40 m tới 80/120/160/200 m theo tier); **[Hoãn]** VAT và bước `characters-bake` tới khi có đám đông lớn | T-0063 |
| MOD-CHR-05 | **[Mã]** tệp `NpcAi/CrowdInstancing.cs` (không phải `Characters/`), không có `Vat.shadergraph` | T-0063 |
| FR-CHR-18, SCH animal | **[Mã]** tính cách `san_dem` + `nightChase` (`NpcAi/Agents/NightHunter.cs`): hiện ban đêm, đuổi trong bán kính, vùng an toàn có điều kiện, bắt → hiệu ứng, hồi sinh về điểm xuất phát; `animals` v3 | T-0064 |
| (ghi chú) | **[Hoãn]** NavMesh chưa cập nhật khi vật `visibleIf` hiện ra | T-0064 |

### BRD/SRS (phạm vi game mẫu)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| Game mẫu E7 | **[Hoãn]** từ mô tả của Huy: thế giới vô tận, nhiều quần xã, phá/đặt khối tự do, chiến đấu, hầm ngục, trùm, chiều không gian khác; bản E7 là lát cắt một zone | T-0064 |

## 3. Tác động

Không đổi công nghệ đã chốt. Dữ liệu cũ vẫn hợp lệ (trường mới đều tuỳ chọn). Bước đổi phiên bản: `placement` 2, `animals` 3, `terrain.erode` 2 → build lại khi chạy.

## 4. Đã áp

Huy duyệt 09/12/2026 ("Duyệt", cùng G-E7). Tài liệu đã sửa, mỗi tài liệu có dòng lịch sử "CR-11 (Huy duyệt 09/12/2026)": DDD-02 1.7, DDD-03 1.6, DDD-04 1.9, DDD-05 1.6. Phần **[Hoãn]** giữ nguyên trong tài liệu dưới dạng ghi chú hoãn.
