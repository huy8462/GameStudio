# CR-09: Gom lệch tài liệu phát sinh ở E5 (T-0048…T-0052)

| Mục | Nội dung |
|---|---|
| Mã | CR-09 |
| Yêu cầu | Huy: làm trọn từng giai đoạn, duyệt một lần cuối giai đoạn |
| Trạng thái | **Đã duyệt và đã áp** (Huy duyệt 01/12/2026) |
| Người soạn | Claude, 01/12/2026 |
| ADR kèm | Không |

## 1. Lý do

E5 làm điều kiện của G-E4 (gộp lưới), nướng ánh sáng, chuyển mốc thời điểm, đèn động. Mã đi khác tài liệu ở các chỗ dưới. **[Mã]** sửa tài liệu theo mã; **[Hoãn]** phần chưa làm.

## 2. Thay đổi đề xuất

### DDD-02 (thế giới)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| EP-WLD-09, MOD-WLD-12 | **[Mã]** bước `engine/build/steps/lighting-bake` (deps `terrain.erode, trees, vegetation, placement`) + `engine/build/blender/bake/bake_zone.py`; cache theo mốc trong `build/lighting-cache` (khoá: hình học zone + vật che + mốc + tham số) | T-0050 |
| PSC-WLD-13 | **[Mã]** chỉ nướng địa hình: lưới dựng thẳng từ heightfield, UV lightmap = vị trí thế giới trên chữ nhật zone (không cần UV2); cây LOD1 và đồ bố trí là vật che; bake DIFFUSE trực tiếp + gián tiếp, trời màu theo độ cao mặt trời (×2,2 khớp SH player); RGBM M = 8 → KTX2 UASTC tuyến tính; **[Hoãn]** OIDN, AO riêng, HDRI mốc làm nền nướng, lightmap đồ tĩnh (UV2 xatlas) | T-0050 |
| CFG-WLD-05 | **[Mã]** mặc định 64 mẫu, atlas 1024 (lõi zone), thời hạn 4 giờ; 2048 cho tier Cao khi có lõi lớn hơn | T-0050 |
| MOD-WLD-16, PSC-WLD-14, CFG-WLD-06 | **[Mã]** `Render/TimeOfDaySystem.cs`: lightmap toàn cục (_GsLmA/B/Blend/Rect/On), chuyển 3 s, đêm tắt dần lightmap, giảm SH môi trường và phản chiếu, chu kỳ ngày đêm nội suy hai mốc; `?tod=`, `?lm=0`, `?todbtn=1`, SendMessage `SetTimeOfDay`/`NextTimeOfDay`; số đo `todSwitch`; **[Hoãn]** lightmap theo từng zone khi nhiều zone cùng hiện, đổi bầu trời HDRI theo mốc | T-0051 |
| MOD-WLD-16 (đèn động), SCH-WLD-01 | **[Mã]** `world.lights[]` (id, position, snap, color, intensity, rangeM, hours, flicker), `Render/LightsSystem.cs`, URP đèn phụ theo pixel khi tier có ngân sách (`TierBudget.DynamicLights` 0/2/4/8) | T-0052 |
| MOD-WLD-13 | **[Mã]** lõi địa hình gộp 2 × 2 khối (`zones/<id>/terrain/core-lod1/q*.glb`); cỏ lấy ánh sáng nướng tại gốc | T-0048, T-0051 |

### DDD-04 (đóng gói)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| PSC-CLI-02 bước 3 | **[Mã]** gộp lưới: địa hình lõi theo góc phần tư (`terrain-merge.ts`), asset generator một vật liệu bảng màu | T-0048 |
| DTO-RTM-01 | **[Mã]** lõi zone thêm `lighting/{lighting.json, lm-<mốc>.ktx2}`; `runtime` thêm `dayNightCycle`, `lights` | T-0050, T-0052 |

### DDD-03 (asset)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| PSC-AST-05 | **[Mã]** glb generator một primitive, vật liệu `palette` (ảnh rộng lũy thừa 2 ≥ 4 × cao 4, NEAREST; ảnh 1 hàng không lũy thừa 2 gây màu sai/không tất định trên WebGL); sinh vật cùng quy ước (creature_gen.py, AnimalSystem.ApplyLook); bỏ UV lát và kim loại riêng theo khe | T-0048 |

## 3. Ảnh hưởng

- Bước mới `lighting.bake` cần Blender; build game có mốc `baked` chạy thêm vài phút lần đầu (cache sau đó).
- Packager v10.

## 4. Đã áp

Huy duyệt 01/12/2026 ("Duyệt: xác nhận"). Tài liệu đã sửa, mỗi tài liệu có dòng lịch sử "CR-09 (Huy duyệt 01/12/2026)": DDD-02 1.5, DDD-03 1.4, DDD-04 1.7. Truy vết SRS, TSD, DDD, UIUX sạch.
