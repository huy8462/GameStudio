# CR-06: Gom lệch tài liệu phát sinh ở E2 (T-0023…T-0032)

| Mục | Nội dung |
|---|---|
| Mã | CR-06 |
| Yêu cầu | Huy đồng ý gom lệch thành một change request khi duyệt G-E2 (29/11/2026) |
| Trạng thái | **Đã duyệt và đã áp** (Huy duyệt 29/11/2026) |
| Người soạn | Claude, 29/11/2026 |
| ADR kèm | Không (không đổi quyết định đã chốt; chỉ ghi cách làm thực tế và trường dữ liệu mới) |

## 1. Lý do

Khi làm E2, mã đi khác tài liệu đã duyệt ở một số chỗ: thêm trường dữ liệu cho player, đổi tên tệp/lớp, hoặc dời phần việc sang pha sau. Mỗi phiếu đã ghi lệch; CR này gom lại để sửa tài liệu một lần. Đánh dấu **[Mã]** là sửa tài liệu cho khớp mã đã chạy; **[Hoãn]** là ghi rõ phần chưa làm và pha sẽ làm.

## 2. Thay đổi đề xuất theo tài liệu

### DDD-04 (runtime, CLI) 1.3 → 1.4

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| DTO-RTM-01 manifest/1 | **[Mã]** thêm `environment {hdri: [{id, env, envRaw, sky, sh}], materials: FileRef[]}` và `audio {ambience: [{zone, todIds, ref, volume, loop, loopPoints?, durationS, file, sidecar}]}`; `credits` để rỗng tới khi có bước credits | T-0026, T-0030, T-0031 |
| PSC-CLI-02 bước 7 | **[Mã]** core = địa hình **LOD1** (trùng đỉnh collider LOD1, tránh lún khi lên dốc — đo A56), LOD0/2/3 vào full, tới khi player có LODGroup | T-0026, T-0028 |
| PSC-CLI-02 bước 1 | **[Mã]** packager là một bước toàn game; các tier cùng cặp (`maxTexture`, `coreTextureMax`) dùng chung texture `tex/t<max>-<core>/` | T-0026 |
| MOD-CLI-04 | **[Mã]** tệp hiện có: `pack-game.ts, manifest.ts, glb.ts, io.ts, audio.ts, textures.ts, metrics.ts, publish.ts, publish-diff.ts`; **[Hoãn]** `check-assets.ts`, `merge.ts`, `compress.ts`, `credits.ts` (E4 asset) | T-0026, T-0032 |
| MOD-RTM-05 | **[Mã]** `ZoneStreamer` lật trục X cho glb (glTFast đổi hệ tay phải → trái bằng lật X; dữ liệu dùng toạ độ thế giới); nạp `.r32` collider | T-0028 |
| PSC-CLI-03 | **[Hoãn]** QA nhẹ khi xuất bản (`qa.result = 'chua_chay'` tới khi có `@gamestudio/qa`), đích `poc`/`web` (hiện dùng `engine/unity/dev/publish-poc.ps1`) | T-0032 |

### DDD-02 (thế giới) 1.x

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| MOD-WLD-13 | **[Mã]** `World/Terrain/{HeightGrid.cs (HeightGrid, TerrainHeights = heightAt/normalAt), TerrainColliderBuilder.cs, TerrainMaterialBinder.cs}`, `Render/Shaders/TerrainSplat.shader` (HLSL viết tay thay `.shadergraph`, để kiểm soát biến thể làm ấm); **[Hoãn]** `ChunkPool`, triplanar tier ≥ Cao, normal map lớp, lớp 5–8 | T-0028, T-0029 |
| EP-WLD-05 | **[Mã]** `terrain.splat` v3: deps `terrain.erode, materials`; `layers.json` có thêm `material` (thư mục vật liệu) | T-0025 |

### DDD-03 (asset, vật liệu, âm thanh) 1.1 → 1.2

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| MOD-AST-11, 12 | **[Mã]** phần Python `engine/build/py/{texproc, hdri, detmath.py}` và bước `engine/build/steps/materials`; **[Hoãn]** gói TS `materials/src/{cc0-scan, ai-texture}` (cùng `engine asset import`, E4) | T-0025 |
| PSC-AST-09 | **[Mã]** nút texture liền mép theo cấu tạo; `assets/materials/<id>.json` (công thức), `assets/materials/_settings.json` (hạ độ phân giải cho game nhỏ/test) | T-0025 |
| PSC-AST-10 | **[Mã]** thêm `env-rgbm.bin` (cubemap GGX RGBM thô, KTX for Unity 3.8 chưa nạp cubemap); SH tính sau khi kẹp radiance ≤ 2 (mặt trời có đèn riêng; tránh rung SH); runtime đổi sang `SphericalHarmonicsL2` bằng tỉ lệ đo qua `Evaluate`, cubemap phản chiếu RGBA32 (RGBAHalf lỗi trên WebGL) | T-0030 |
| MOD-AST-13, PSC-AST-11 | **[Mã]** bước `engine/build/steps/audio` (chỉ mục `audio.json` `audio-index/1`, sidecar `<id>.audio.json`), cấu hình `assets/audio/<id>.json`; player `Audio/{AudioSystem, AmbienceLoop, AudioManifest}.cs`; **[Hoãn]** đổi âm nền theo zone và mốc giờ | T-0031 |
| Schema | **[Hoãn]** schema cho công thức vật liệu, `materials/1`, `hdri-sh/1`, `audio-index/1` (cùng schema asset E4) | T-0025, T-0031 |

### DDD-05 (nhân vật) 1.2 → 1.3

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| MOD-CHR-01, IF PlayerController | **[Mã]** `PlayerController(PlayerConfig, TerrainHeights)`, `Tick(dt, input, camYaw)`; `PlayerSystem` thay `CameraPlayerSystem`; thân viên nang tạm | T-0028 |
| STM-CHR-01 | **[Hoãn]** `Ngoi`, `Boi`, kẹp `playArea` (PSC-CHR-08), bước chân, camera ngôi một, `Input/ActionButtons.cs` | T-0028 |

### DDD-04 MOD-RTM-15, DDD-00 MOD-GEN-01, 02

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| Bản C# | **[Mã]** `Shared/Rng/Pcg32.cs` (namespace `GameStudio`), `Shared/Expr/*` (namespace `GameStudio.Expr`, mẫu `TryXxx` thay `Result`); vector chung `engine/shared/expr/vectors/table.json`, `rng/vectors.json` thêm shuffle, pick | T-0027 |

### DDD-09, SRS-09 (studio)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| DTO-DEV-03, PSC-DEV-06 | **[Mã]** `versions.json` mục `unity` có `packages` (mã gói `com.unity.*` → bản); doctor đọc thư mục Unity Hub (`UNITY_HUB_EDITORS`) thay `Unity Hub --headless editors -i`; bỏ probe `pinned` | T-0023 |
| MOD-DEV-03 | **[Mã]** 5 skill `engine-unity-{build, gameplay, render, perf, qa}`; giữ `threejs-image-generator`, `threejs-audio-generator` | T-0024 |
| HANDOFF-API §1, §6.1; brief | **[Mã]** bỏ "8 skill gốc", scaffold Vite | T-0024 |

### SRS-01, DDD-00 (ảnh hưởng, phiên bản)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| MOD-GEN-08, PSC-GEN-03 | **[Mã]** `impact` trong `@gamestudio/schema`; mẫu chỉ runtime viết dạng con trỏ có `~1`; **[Hoãn]** `isNewAppearance` (E4) | T-0032 |
| FR-INT-19 | **[Mã]** phiên bản **dữ liệu** phía CLI (`build/data-versions.json`, ghi khi build đủ thành công); **[Hoãn]** brief vN+1 sau xác nhận (W1/W3); AC-01-05 phần `lighting` kiểm lại ở E5 | T-0032 |

## 3. Ảnh hưởng

- Không đổi hành vi mã; chỉ sửa tài liệu cho khớp. Tăng phiên bản: DDD-00, 02, 03, 04, 05, 09; SRS-01, 09 (mục truy vết); HANDOFF-API.
- Chạy lại script truy vết `docs/{SRS,TSD,DDD}/tools/*-trace.py` sau khi sửa.

## 4. Đề xuất

Duyệt toàn bộ mục **[Mã]** và **[Hoãn]** như trên. Sau khi Huy duyệt, Claude sửa các tài liệu, ghi lịch sử thay đổi "CR-06 (Huy duyệt …)", chạy truy vết, commit một lần.

## 5. Đã áp

Huy duyệt ngày 29/11/2026 ("Đồng ý cả 2"). Claude đã sửa tài liệu cùng ngày; mỗi tài liệu có dòng lịch sử "CR-06 (Huy duyệt 29/11/2026)".

| Tài liệu | Phiên bản mới |
|---|---|
| DDD-00 | 1.4 (MOD-GEN-01, 02, 08, PSC-GEN-03) |
| DDD-02 | 1.2 |
| DDD-03 | 1.2 |
| DDD-04 | 1.4 |
| DDD-05 | 1.3 |
| DDD-09 | 1.2 |
| SRS-01 | 1.2 (FR-INT-19, AC-01-05) |
| SRS-09 | 1.4 (FR-DEV-02, FR-DEV-20, AC-09-01) |
| HANDOFF-API.md | mục 4 bỏ "8 skill gốc", scaffold Vite; ghi ngày 29/11/2026 |

Các mục **[Hoãn]** được ghi trong tài liệu là "chưa làm ở E2, làm ở <pha>". Script truy vết SRS, TSD, DDD, UIUX chạy sau khi sửa: không lỗi, không mã trùng, không tham chiếu thiếu.
