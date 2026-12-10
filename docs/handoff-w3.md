# Bàn giao W3 (09/12/2026: chờ Huy duyệt G-W3)

Đọc kèm: `docs/gates/G-W3.md`, `docs/CR/CR-15-W3-LECH-TAI-LIEU.md` (chờ duyệt), phiếu `docs/tickets/T-0081…T-0088.md`,
`web/README.md`, `docs/handoff-w2.md`.

## Trạng thái repo

- Nhánh `claude/project-thread-i2yq06`, dựng trên nhánh W2 (`claude/project-thread-r54d7j`, PR 4 chưa gộp; PR 4 gồm W1).
  Một PR cho cả W3; gộp PR 3, PR 4 trước rồi PR W3.
- Migration `web/api/drizzle/0002_w3_editor.sql` (edit_locks, change_proposals, assets, asset_reviews, relay_calls.meta).
- Gói: `engine/intake` thêm `propose/` (outputSchema `propose/1`); `@gamestudio/cli/lib` thêm `impactFor`;
  `web/shared/src/editor/` (lõi editor dùng chung); schema npc/1, animal/1 thêm `combat`, `invulnerable` (tuỳ chọn).
- Unity: `EditMode/` (EditModeSystem, EditPicking, RuntimeDataApplier), `PlacementSystem.Edit.cs`, `AnimalSystem.Live.cs`,
  `DialogueSystem.LoadTree`, `TimeOfDaySystem.SetHour`, `GsBridge.Editor` + jslib `GsEditor`, `Tests/EditModeTests.cs`.
  Chưa biên dịch/chạy (cần Unity trên máy Huy).

## Hợp đồng trang ↔ player (mode=preview)

SendMessage('GameStudio', …): `EditMode {on}`, `SetCamera free|player`, `SetTool {tool, groundSnap, grid}`, `Highlight id`,
`PickGround {x,y (phần khung 0..1), req}`, `ShowProxy {id, position}`, `ResetSeed id|''`, `SetHour h`,
`ApplyRuntimeData {files:{tệp: giá trị}}`. Sự kiện `gs:pick`, `gs:gizmo`, `gs:point`, `gs:ground`, `gs:applied`.

## Chạy thử cục bộ

- `pnpm -r --if-present run build` trước `pnpm vitest run web` (106 test).
- Đề xuất thay đổi và nháp thoại cần cầu nối Claude Code trên máy người dùng (CR-13); test dùng relay giả.

## Việc còn lại

- Cổng: m1 Unity EditMode + WebGL, m2 hai tài khoản trên poc (AC-08-03, 04), m3 áp nóng ≤ 2 s + AC-08-02, m4 duyệt CR-15.
- W4 nhận: publish/export/import, share_links, job `asset` (generator trong worker), áp nóng khí quyển/hậu kỳ.
- Sau duyệt CR-15: sửa SRS-05, 06, 07, 08, DDD-04 (IF-RTM-04), DDD-08, UIUX theo bảng CR-15.
