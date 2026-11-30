# @gamestudio/asset-import

Nhập asset 3D CC0 và kho asset theo game (MOD-AST-02…06, 17; PSC-AST-01…04, 14; T-0041, T-0044). Lệnh CLI: `engine asset import|check|turntable|submit|review` (`engine/cli/src/commands/asset*.ts`).

## Luồng nhập (`importAsset`)

1. Kiểm license (`license.ts`): miền URL nguồn trong `config/cc0-sources.json`, loại nội dung được duyệt; license chuẩn hoá về `CC0-1.0`, khác thì chỉ nhận khi URL có trong `config/license-exceptions.json` (ERR-AST-01, 02). Kiểm trước mọi xử lý.
2. Chuẩn hoá (`geometry.ts`): bake biến đổi node, pivot giữa đáy, co theo `--real-size`, tên `<loai>-<ten>-<bien-the>`, đặt cảnh mặc định (glTFast cần).
3. LOD: LOD0 ≤ trần loại (`DEFAULT_CAPS` hoặc `budgets.json assetCaps`), LOD1 40 %, LOD2 15 % (meshoptimizer).
4. Đồng bộ màu (`material-sync.ts`): ΔE2000 tới màu palette vai trò `vat_lieu`, dịch a/b hệ số 0,7 qua baseColorFactor; gộp vật liệu trùng.
5. Ghi `assets/models/<id>/v<n>/lod{0,1,2}.glb` (Meshopt), `assets/evidence/<sha256>`, `assets/provenance/<id>@<n>.json` (`provenance/1`), bản ghi `asset/1` trạng thái `Nhap` trong `assets/registry.json`.

Đầu vào hiện là tệp đã tải + `<tệp>.source.json` `{url, author, title, license, retrievedAt}` (chưa tự tải).

## Kiểm và duyệt

- `checkAssets(assetsDir, {refs})`: provenance hợp lệ schema, khớp id/phiên bản, bằng chứng cc0 còn đúng sha256, có lod0. Bước `placement`, `animals` gọi để Fail chỉ rõ asset (AC-03-04).
- `review.ts`: `submit` (cần turntable 4 góc, không Fail ngân sách) → `ChoDuyet`; `review` approve/reject (từ chối cần `reasonCode`); highRisk cần 2 lần approve; `reviewBatch(recipeRef)` duyệt lô khi recipe đã có bản `DaDuyet` (bỏ highRisk).
- `budgetCheck`: tam giác LOD0, cạnh texture ≤ 2048 theo tỉ lệ pass/warn/fail; vật liệu ≤ 4 là ngưỡng cứng.

## Kiểm thử

`asset-import.test.ts` (AC-03-01, 02, 04, ΔE2000 Sharma), `review.test.ts` (AC-03-06, duyệt lô).