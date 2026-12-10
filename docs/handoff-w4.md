# Bàn giao W4 (10/12/2026: chờ Huy duyệt G-W4)

Đọc kèm: `docs/gates/G-W4.md`, `docs/gates/W4-RA-SOAT-BAO-MAT.md`, `docs/CR/CR-16-W4-LECH-TAI-LIEU.md` (chờ duyệt), phiếu
`docs/tickets/T-0089…T-0095.md`, `docs/handoff-w3.md`.

## Trạng thái repo

- Nhánh `claude/project-thread-nrrh83`, dựng trên nhánh W3 (`claude/project-thread-i2yq06`, PR 5). Một PR cho cả W4; gộp
  PR 3, 4, 5 trước rồi PR W4.
- Migration `web/api/drizzle/0003_w4_publish.sql`: publications, share_links, asset_usages, uploads, import_checks; assets
  thêm tags, object_key, sha256, replacement_ref; trạng thái NgungDung.
- Api: `services/{publish,links,sharing,library,packages,package-store,uploads,intake-reverse}.ts`,
  `routes/{publish,library}.ts`. Worker: `publish.ts` (job publish, export). Shared: `w4/{publish,packages}.ts`,
  `editor/env-fields.ts`, `node/zip-write.ts`, `ObjectStore.files`.
- App: tab Môi trường, Kho asset, JSON thô, Chia sẻ & xuất bản; trang `#/nhap`; khối Kiểm duyệt ở Quản trị.
- Engine: `@gamestudio/cli/lib` xuất `readSource`, `checkImport`; `engine import` nhận `manifest-goi.json`.
- `pnpm-workspace.yaml` overrides `cross-spawn` 7.1.2 (NFR-WEB-09).

## Kho đối tượng (mới)

`public/play/<publicId>/` (bản bất biến + credits.json), `private/publish/<gameId>/<n>/` (publish.json + ảnh dữ liệu nguồn
để tính thay đổi), `private/exports/<gameId>/<jobId>.zip` (giữ 3), `private/assets/<gameId>/<assetId>/<v>/`,
`private/tmp/uploads/<id>[.zip]`.

## Chạy thử cục bộ

- `pnpm -r --if-present run build` trước `pnpm vitest run web` (135 test).
- Job publish cần build hiện hành + player trong ảnh worker (QA nhẹ) + gitleaks; thiếu player thì bản là "chưa đạt".

## Việc còn lại

- Cổng: m1 Unity (từ G-W3), m2 xuất bản + link trên poc/A56, m3 game thứ hai (BO-01…03, BO-09), m4 duyệt CR-16.
- Sau W4: job asset (nhập URL/forge trong worker), áp nóng world.json trong player, dọn tệp tải dở, gộp asset trùng sha256.
