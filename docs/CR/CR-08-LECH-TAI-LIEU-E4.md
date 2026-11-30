# CR-08: Gom lệch tài liệu phát sinh ở E4 (T-0040…T-0047)

| Mục | Nội dung |
|---|---|
| Mã | CR-08 |
| Yêu cầu | Huy: làm trọn từng giai đoạn, duyệt một lần cuối giai đoạn |
| Trạng thái | **Đã duyệt và đã áp** (Huy duyệt 30/11/2026) |
| Người soạn | Claude, 30/11/2026 |
| ADR kèm | Không (không đổi quyết định đã chốt) |

## 1. Lý do

E4 làm nhập asset CC0, generator theo họ, kit-builder, turntable và duyệt, bố trí theo luật, 6 họ khung xương, động vật theo dữ liệu. Mã đi khác tài liệu đã duyệt ở các chỗ dưới. **[Mã]** là sửa tài liệu cho khớp mã đã chạy; **[Hoãn]** là phần chưa làm và pha sẽ làm.

## 2. Thay đổi đề xuất theo tài liệu

### DDD-03 (asset)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| MOD-AST-01, 02 | **[Hoãn]** `safe-fetch`, chụp trang bằng chứng, API Poly Haven (E5 hoặc khi Huy duyệt tải); **[Mã]** `engine asset import --file` nhận tệp đã tải + `<tệp>.source.json`, kiểm miền/license cùng luật PSC-AST-01 | T-0041 |
| MOD-AST-03, 04 | **[Mã]** chuẩn hoá và LOD bằng gltf-transform + meshoptimizer trong `engine/build/asset-import`; chỉ glb/gltf; **[Hoãn]** đổi FBX/OBJ qua Blender, UV2 xatlas (cùng lighting.bake, E5) | T-0041 |
| PSC-AST-04 | **[Mã]** đồng bộ màu bằng hệ số baseColorFactor (ΔE2000, hệ số 0,7) thay dịch từng điểm ảnh; **[Hoãn]** atlas khi > 4 vật liệu (hiện cảnh báo) | T-0041 |
| MOD-AST-07, 08, 09 | **[Mã]** gói `engine/build/asset-forge`: `mesh, primitives (12), gltf, registry, run-recipe, kit-builder (họ nha), organic (họ da, goc-cay), creature (họ sinh-vat, Blender)`; kit nằm trong mã thay `kits/<kit>.json`; vật thể hữu cơ bằng TS (nhiễu trên cầu chia) thay Blender metaball | T-0042, T-0043, T-0046 |
| PSC-AST-05, 08 | **[Mã]** glb generator phải có cảnh mặc định (glTFast); chặn lô theo `styleBibleVersion` null; đánh giá vật liệu ≤ 4 là ngưỡng cứng | T-0042, T-0044 |
| MOD-AST-10, PSC-AST-06 | **[Mã]** turntable qua player `?turntable=` với ánh sáng studio thủ tục (chưa HDRI studio_small_09), trang dùng chính bản build player (`engine/qa/src/turntable.ts`), lưới ảnh `grid.png` cho duyệt lô; **[Hoãn]** ảnh trong cảnh (inScene) | T-0044 |
| PSC-AST-14 | **[Mã]** duyệt trong registry tệp (`engine asset submit|review`, highRisk 2 lần approve, `--recipe` duyệt lô khi recipe đã có bản DaDuyet); web (MOD-AST-19, 20) ở W | T-0044 |
| DTO-AST-01 | **[Mã]** thêm `realSize`, `animation {family, bones, clips, baseSpeed}`; schema `asset/1`, `provenance/1` trong `@gamestudio/schema` | T-0041, T-0046 |
| CFG-AST-02 | **[Mã]** `budgets.json` có `assetCaps` tuỳ chọn (thiếu thì đề xuất DDD) | T-0041 |

### DDD-02 (thế giới)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| EP-WLD-08, MOD-WLD-11 | **[Mã]** bước `placement` deps `terrain.erode, water`; kiểm provenance mọi asset dùng (AC-03-04); player `World/Placement/PlacementSystem.cs` (instancing LOD0 < 40 m / LOD1, collider hộp/viên nang); **[Hoãn]** alignToNormal, avoidRoadM (chưa mask đường) | T-0045 |
| MOD-WLD-13 | **[Mã]** lưới địa hình không đổ bóng, chỉ nhận bóng (A56 E4: bớt draw call bản đồ bóng) | T-0047 |
| SCH-WLD-01 | **[Mã]** `placementRule.scale` (khoảng co giãn), `placedObject.snap` (y theo mặt đất) | T-0045 |

### DDD-05 (nhân vật, động vật)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| MOD-CHR-03, DTO-CHR-07 | **[Mã]** khung xương 6 họ và clip tối thiểu trong `engine/build/blender/creature/families.py`; mô hình sinh thẳng trên khung xương họ (không retarget); thông tin họ nằm trong `asset.animation` thay `family.json` riêng | T-0046 |
| PSC-CHR-01 | **[Hoãn]** retarget mô hình CC0 về họ: khi có nguồn mô hình động vật CC0 được duyệt | T-0046 |
| MOD-CHR-04 | **[Mã]** mô hình sinh vật một vật liệu bảng màu (`asset.animation.parts`), tắt bóng con nhỏ, ẩn > 60 m (A56: 357 draw call); `NpcAi/AnimalSystem.cs` dùng Animation Legacy của glTFast (CrossFade 0,2 s, tốc độ clip = vận tốc / baseSpeed) thay Playables `AnimatorPool`; **[Hoãn]** IK chân tier ≥ Vừa (FR-CHR-10), HeadLook, CharacterLod (E6) | T-0047 |
| MOD-CHR-07, 08, 16, DTO-CHR-05 | **[Hoãn]** graph hành vi, thư viện hành động, luật spawn đầy đủ (E6); E4 dùng hành vi tối giản (nghỉ/đi lang thang/chạy trốn/bay vòng/bơi vòng) và `spawn {count, around, radiusM}` trong `animal.json` | T-0047 |
| DTO-CHR-03 | **[Mã]** schema `animal/1` (kind theo `data/entities/animals/*.json`), bước `animals` theo zone chép mô hình + clip vào core | T-0047 |
| CFG-CHR-06 | **[Mã]** NavMesh lát dựng 16 m trên Web (A56: lát 64 m mất 200–290 ms/khung) | T-0040 |

### DDD-04 (QA)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| MOD-QA-02 | **[Mã]** chụp `?view=` tắt bóng camera mặc định (`?viewshadow=1` giữ), chờ việc nạp bất đồng bộ (`PendingLoads`, tối đa 1.800 khung); hồi quy bóng kiểm bằng mắt / A56 | T-0040 |

### SRS

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| FR-AST-12 | **[Hoãn]** 3 ảnh tham chiếu Gemini cho asset rủi ro cao: cần khoá Gemini và gọi dịch vụ ngoài | — |
| FR-CHR-39 | **[Hoãn]** kiểm phong cách theo style bible khi style bible được duyệt | T-0046 |

## 3. Ảnh hưởng

- Bước build mới: `placement`, `animals`; packager v9 (deps thêm hai bước). Game cũ không có luật/động vật vẫn build được (bước ra tệp rỗng).
- Visual regression không còn so bóng.

## 4. Đã áp

Huy duyệt 30/11/2026 ("Duyệt G-E4 có điều kiện như trên và duyệt CR-08, sang E5"). Tài liệu đã sửa, mỗi tài liệu có dòng lịch sử "CR-08 (Huy duyệt 30/11/2026)": DDD-02 1.4, DDD-03 1.3, DDD-04 1.6, DDD-05 1.4, SRS-03 1.2, SRS-05 1.2. Truy vết SRS, TSD, DDD, UIUX sạch.
