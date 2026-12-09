# Bàn giao E8 (09/12/2026: xong phần Claude, G-E8 chờ Huy)

Đọc kèm: `docs/gates/G-E8.md`, `docs/CR/CR-12-LECH-TAI-LIEU-E8.md` (chờ duyệt), phiếu `docs/tickets/T-0065.md`, `T-0066.md`.

## Trạng thái repo

- Nhánh cục bộ `claude/e8` trên máy Huy (từ origin/main 57fe551). **Chưa push**; một PR cho cả E8.
- `games/lu-khach-khoi-vuong/.intake/` chưa commit (mô tả gốc, giữ nguyên).
- Kiểm NavMesh visibleIf: `node engine/unity/dev/probe-visibleif.mjs` (QaProbe chỉ chạy `mode=test`).

## Phiếu

| Phiếu | Nội dung | Trạng thái |
|---|---|---|
| T-0065 | visibleIf đánh giá lúc nạp (hết đua với thu nguồn NavMesh: nguyên nhân bot lệch 3 m); NavMesh dựng lại ô khi vật hiện/ẩn; GameState.Touch sau nạp bản lưu; QaProbe | xong, chờ số A56 |
| T-0066 | `docs/huong-dan/LAM-GAME-MOI.md` | xong |

## Việc còn lại

- Huy: push + PR E8, cho chép bản build lên poc, đo A56 4 tier + khung lúc lợp mái, duyệt G-E8 và CR-12.
- Áp CR-12 vào SRS-00, BRD-00, SRS-09, DDD-02/04/05 sau khi Huy duyệt.
- Game thứ hai: sau W1–W4 (Huy chọn 09/12), dùng hướng dẫn T-0066.
