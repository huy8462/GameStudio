---
gate: G-E8
date: 2026-12-09
autoChecks:
  - { id: c1, desc: "Bot game mẫu 3 seed × 2 trùng nhau, 0 kẹt", result: dat, evidence: "seed 1: 2081/2081 m, seed 2: 2085/2085, seed 3: 2082/2082; 0 kẹt, vị trí cuối trùng, 0 lỗi console; navSources 361 cả 6 lần" }
  - { id: c2, desc: "NavMesh theo visibleIf", result: dat, evidence: "probe-visibleif.mjs: trước cờ 361 nguồn, thú đi thẳng qua chỗ nơi trú (16 m); bật khung/tuong/mai: 364 nguồn, navRebuilds 4 (1 ô × 4 họ), cả 4 họ bị chặn trên 3 đoạn, đi vòng 16,5–17,9 m; lời gọi dựng lại 0,21 ms" }
  - { id: c3, desc: "Kiểm thử, ngân sách", result: dat, evidence: "Unity EditMode 99/99 (2 test T0065 mới); player 9,27 MB / 10 MB, build 3 lần cùng cỡ" }
  - { id: c4, desc: "Tài liệu làm game mới", result: dat, evidence: "docs/huong-dan/LAM-GAME-MOI.md (T-0066)" }
manualChecks:
  - { id: c5, desc: "A56: số đo 4 tier (c1 tam giác ≤ 650k, navOver100 = 0) và khung lúc nơi trú hiện" }
  - { id: m1, desc: "Duyệt CR-12", result: dat, evidence: "Huy duyệt 09/12/2026, đã áp" }
risks:
  - "Khung > 100 ms lúc dựng lại NavMesh chỉ đo được trên máy dev không GPU (4 khung, dài nhất 134 ms; dựng ban đầu cùng máy 4832 khung, 300 ms): số thật chờ A56."
  - "Game thứ hai (BO-01, BO-02, BO-03 phần E8, BO-09) chưa kiểm chứng: dời tới khi có Web Studio (CR-12)."
  - "Lỗi tìm thêm, đã sửa: nạp bản lưu không tăng GameState.Version nên nơi trú/HUD không cập nhật tới lần đổi trạng thái sau."
proposal: "Đề xuất QUA G-E8 khi có số A56 (c5) và Huy duyệt CR-12."
status: da_qua
huyGate: { by: Huy, at: "2026-12-09T23:20", note: "Duyệt G-E8" }
conditions:
  - "Số A56 4 tier + khung lúc lợp mái nơi trú (c5) gửi sau"
  - "CR-12 đã duyệt và đã áp 09/12/2026; còn lại số A56 c5"
---

# Báo cáo cổng G-E8 (đã qua có điều kiện 09/12/2026)

Đích theo CR-12: điều kiện G-E7 và tài liệu làm game mới; game thứ hai dời sang cổng W.

## Phiếu E8

T-0065 (NavMesh theo visibleIf, bot tất định, sửa nạp bản lưu), T-0066 (hướng dẫn làm game mới). Lệch tài liệu: `docs/CR/CR-12-LECH-TAI-LIEU-E8.md`.

## Cách đo c5 (Huy)

1. Claude chép bản build E8 lên poc (tên `gamestudio-e8`) khi Huy cho phép.
2. A56: mở `…/gamestudio-e8/?perf=1&tier=<thap|vua|cao|toi_da>&manifest=pkg-khoi/manifest.json`, đi 20 s, gửi dòng perf-gon.
3. Tier Vừa: dựng đủ nơi trú (khung, tường, mái), gửi thêm dòng perf-gon ngay sau khi lợp mái (khung lúc dựng lại NavMesh).
