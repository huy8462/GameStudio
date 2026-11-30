# @gamestudio/asset-forge

Generator asset theo họ (MOD-AST-07…09, PSC-AST-05; FR-AST-07…11, 13; T-0042, T-0043, T-0046). Lệnh: `engine asset forge --recipe <tệp> [--variants n]`.

## Họ có sẵn

| Họ | Tệp | Tham số chính |
|---|---|---|
| `primitive` | `primitives.ts` | `type`: cot, dam, mai, tuong, cua, bac, hangRao, daTang, thung, chum, ban, ghe + tham số riêng (schema có mặc định) |
| `nha` | `kit-builder.ts` | gian, tang, khauDo, sau, caoTang, mai (hai-mai/bon-mai/mai-bang), doc, cua, cuaSo, hien |
| `da`, `goc-cay` | `organic.ts` | đá tảng (cầu chia + nhiễu fbm), gốc cây (tròn xoay, rễ lồi) |
| `sinh-vat` | `creature.ts` + `engine/build/blender/creature/` | family (nguoi, thu4_nho, thu4_lon, gia_cam, chim, ca), heightM, lengthM, proportions, colors |

Loài mẫu của `sinh-vat`: `recipes/sinh-vat/*.json` (12 loài, 2 mỗi họ).

## Chạy recipe

`runRecipe(recipe, {assetsDir, by, nowIso})`: kiểm `generatorVersion` (semver major), tham số (Ajv) → `Pcg32(deriveSeed(seed, họ, phiên bản))` → `MeshBuilder` → glTF (khe vật liệu, cảnh mặc định) → collider (hộp, viên nang khi thuôn > 3) → LOD (trần theo loại) → glb Meshopt + `collider.json` → provenance generator (`recipeHash = sha256(JCS(recipe))`) → bản ghi `Nhap` có `realSize`. Biến thể: `seed_i = deriveSeed(seed, 'variant', i)`, tham số lấy đều trong `safeRanges`.

`sinh-vat` chạy Blender 5.2 headless (`GS_BLENDER`): khung xương chuẩn của họ, khối thân gắn cứng theo xương, clip thủ tục → glb skin + animation; bản ghi có `animation {family, bones, clips, baseSpeed}`.

Generator không đọc tệp, mạng, thời gian; glb tất định (NFR-AST-03). Họ mới: phiếu riêng, Opus (FR-AST-13).

## Kiểm thử

`asset-forge.test.ts` (AC-03-03, tất định, 12 primitive, hữu cơ, collider), `creature.test.ts` (12 loài, cần Blender).