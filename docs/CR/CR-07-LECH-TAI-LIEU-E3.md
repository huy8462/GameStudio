# CR-07: Gom lệch tài liệu phát sinh ở E3 (T-0033…T-0039)

| Mục | Nội dung |
|---|---|
| Mã | CR-07 |
| Yêu cầu | Huy: làm trọn từng giai đoạn, duyệt một lần cuối giai đoạn (29/11/2026) |
| Trạng thái | **Đã duyệt và đã áp** (Huy duyệt 30/11/2026) |
| Người soạn | Claude, 29/11/2026 |
| ADR kèm | Không (không đổi quyết định đã chốt) |

## 1. Lý do

E3 làm nước, cây, thực vật, gió, cỏ, bầu trời, visual regression và `engine upgrade`. Mã đi khác tài liệu đã duyệt ở các chỗ dưới. **[Mã]** là sửa tài liệu cho khớp mã đã chạy; **[Hoãn]** là ghi phần chưa làm và pha sẽ làm. Sau khi Huy duyệt, Claude sửa tài liệu theo bảng này và nâng phiên bản.

## 2. Thay đổi đề xuất theo tài liệu

### DDD-02 (thế giới)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| EP-WLD-06 | **[Mã]** `water` dep `terrain.erode` (heightfield) thay `terrain.mesh`; dùng lại lưới chunk qua mã | T-0033 |
| MOD-WLD-09, 14 | **[Mã]** lưới ô 4 m (không earcut, không `sdf.ts`), chỉ lưu `depth.r8` trên lưới collider LOD1 (bọt bờ tính từ độ sâu trong shader), `water.json`; player `WaterZone.cs` + `Water.shader` HLSL theo tier (màu theo độ sâu, sóng, phản chiếu trời, bọt bờ); **[Hoãn]** phản chiếu cảnh, khúc xạ (tier Cao, E5), bơi (`abilities.swim`), hướng chảy theo `flow` từng vùng | T-0033 |
| MOD-WLD-10, PSC-WLD-11 | **[Mã]** tách bước `trees` (toàn game, cache theo công thức) khỏi `vegetation` (dep `trees`); khoá cache là inputHash của bộ điều phối (đổi `tree_gen.py` phải tăng `version` bước); **[Hoãn]** UV/texture vỏ, `variants`, turntable, provenance generator đầy đủ (E4) | T-0034 |
| PSC-WLD-10 | **[Mã]** mật độ Poisson Bridson đo theo số ứng viên thực tế (`areaM2`), không dùng ước lượng 1/(πr²·0,7) (Bridson dày hơn ~40 %) | T-0035 |
| PSC-WLD-11 | **[Mã]** impostor 8 hướng ngang (camera ngang mặt đất), chỉ màu + alpha, nướng bằng Cycles CPU (EEVEE lỗi khi headless); **[Hoãn]** bát diện 8×8 có normal, cross-fade dither | T-0034, T-0035 |
| MOD-WLD-10 | **[Mã]** `tree_gen.py` tự dựng ống thân/cành từ điểm Sapling để LOD0 ≤ 8k tam giác; màu lá nhân sẵn vào `leaf.png` (exporter glTF bỏ nút nhân) | T-0034 |
| MOD-WLD-15 | **[Mã]** `World/Vegetation/{VegetationData, TreeAssets, VegetationSystem, GrassSystem}.cs`, shader HLSL `Impostor`, `TreeWind`, `Grass` (thay `InstancedSpecies.cs`, `ImpostorMaterial.cs`, `GrassField.cs`, shader graph); cull theo khối chunk 64 m; cỏ sinh trên CPU theo ô 4 m (WebGL2 không có compute); va chạm thân cây bằng hồ 48 capsule cho cây LOD0 gần | T-0035, T-0036 |
| FR-WLD-24 | **[Mã]** gió là một cường độ toàn cục `weather.wind` + hướng; **[Hoãn]** gió giật, vùng gió | T-0036 |
| MOD-WLD-16 | **[Mã]** `Render/Atmosphere.cs`: mốc thời điểm ban đầu (mốc đầu có mặt trời > 10°), Skybox/Procedural, sương theo khoảng cách, URP Volume (tone mapping mọi tier, bloom tier ≥ Vừa); `agx` chạy bằng Neutral của URP; **[Hoãn]** đổi mốc lúc chạy, mây, mưa, sương theo độ cao, sương sớm, chỉnh màu theo style bible (E5 cùng lighting.bake) | T-0037 |

### DDD-04 (runtime, CLI, QA)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| DTO-RTM-01 manifest/1 | **[Mã]** thêm `vegetation {trees: [{species, lod0, lod1, impostor, …}], instances}` (cây nằm ngoài `parts`), `water`, `runtime {timeOfDay, atmosphere, postFx, weather}`; atlas impostor là PNG (chưa KTX2) | T-0033, T-0035, T-0037 |
| PSC-GEN-03, SRS-04 §6.2 | **[Mã]** `/world.json/postFx`, `/world.json/atmosphere` không còn "chỉ runtime": packager v7 chép vào `manifest.runtime`, đổi chúng cần chạy lại packager (vài giây, không zone) | T-0037 |
| MOD-QA-01, 02 | **[Mã]** gói `@gamestudio/qa` (`visual/{png, compare, capture, run-visual}.ts`): SSIM khối 8×8 + tỉ lệ điểm ảnh khác tự viết (thay pixelmatch), chụp Chromium SwiftShader 640×360 qua bản build Unity player với `?view=`; baseline `games/<id>/qa/baseline/{<view>.png, baseline.json}` kèm người và lý do | T-0038 |
| IF-RTM (tham số URL) | **[Mã]** thêm `?view=x,y,z,yaw,pitch` (khung chụp lặp lại được: timeScale 0, gió 0, `_GsTime` 0, báo `view-ready/1`) | T-0038 |
| MOD-CLI-08, PSC-CLI-06 | **[Mã]** `upgrade/run.ts` gộp workspace/run/apply; chỉ thay `data/` (brief, qa, assets chỉ sao để build); **[Hoãn]** migrate thật (chưa có schemaVersion 2) | T-0039 |
| PSC-CLI-03 | **[Hoãn]** QA nhẹ khi xuất bản vẫn `chua_chay`; `engine qa --visual` đã có, nối vào publish ở E4 cùng `/qa-light` | T-0038 |

### SRS-02, SRS-04

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| FR-WLD-23 | **[Mã]** khoảng impostor của lớp mặc định 30 m, player chặn trên theo tier (Thấp 16, Vừa 20, Cao 30, Tối đa 40 m; sau đo A56); cỏ bán kính 20/35/60 m (Thấp/Vừa/Cao) đúng đề xuất | T-0035, T-0036 |
| FR-WLD-34 | **[Hoãn]** chỉ có sương theo khoảng cách và gió; mây, mưa, sương theo độ cao, sương sớm → E5 | T-0037 |
| FR-WLD-35 | **[Hoãn]** chỉnh màu theo style bible → E5 | T-0037 |
| FR-WLD-40 | **[Hoãn]** vật liệu và HDRI hiện sinh bằng mã (chưa dùng CC0); ghi nguồn qua `manifest.credits` khi có bước credits (E4 asset) | — |
| FR-QA-09 | **[Hoãn]** nút chấp nhận baseline trên web (W) | T-0038 |

## 3. Ảnh hưởng

- Không đổi API công khai đã chốt; trường manifest mới đều là tuỳ chọn với player cũ.
- Test: kỳ vọng impact trong `publish.test.ts` đổi theo mục PSC-GEN-03.
- Rủi ro: baseline ảnh chụp bằng SwiftShader chỉ so được trên cùng máy/phiên bản Chromium.

## 4. Đã áp

Huy duyệt ngày 30/11/2026 ("Duyệt G-E3 và CR-07"). Claude sửa tài liệu cùng ngày; mỗi tài liệu có dòng lịch sử "CR-07 (Huy duyệt 30/11/2026)".

| Tài liệu | Phiên bản mới |
|---|---|
| DDD-00 | 1.5 (PSC-GEN-03) |
| DDD-02 | 1.3 (MOD-WLD-09, 10, 14, 15, 16; EP-WLD-06, 07; PSC-WLD-10, 11) |
| DDD-04 | 1.5 (DTO-RTM-01, MOD-QA-02, MOD-CLI-08, PSC-CLI-03, 06) |
| SRS-02 | 1.1 (FR-WLD-23, 34, 35, 40) |
| SRS-04 | 1.6 (mục 6.2, FR-QA-09) |

Script truy vết SRS, TSD, DDD, UIUX chạy sau khi sửa: không mã trùng, không tham chiếu thiếu.
