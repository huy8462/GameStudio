---
gate: G-E7
date: 2026-12-09
autoChecks:
  - { id: c3, desc: "Bot 600 s × 2 trùng nhau, 0 kẹt", result: mot_phan, evidence: "game thử: 2 lần trùng, 0 kẹt (T-0061). Game mẫu: 0 kẹt, 0 rơi, 0 xuyên, 60/62 đích; 2 trong 3 cặp chạy trùng từng số, 1 cặp lệch 3 m quãng đường (xem rủi ro)" }
  - { id: c4, desc: "Ảnh QA lặp lại ổn định", result: dat, evidence: "game thử 4 góc trùng tuyệt đối qua nhiều lần (cubemap đúng số mip, SH sau HDRI); game mẫu 5 góc SSIM 1,0 giữa hai lần chạy" }
  - { id: c5, desc: "JSON perf rút gọn, số vật liệu, bộ nhớ", result: dat, evidence: "perf-gon/1 trên trang nạp (nút Đủ/Gọn, ?perffull=1); RenderStats tự đếm vật liệu (Material Count = 0 trên Web); game mẫu mỗi asset 1 vật liệu" }
  - { id: c7, desc: "FR-CHR-22 đám đông xa", result: dat, evidence: "CrowdInstancing: lưới tĩnh nướng + RenderMeshInstanced 40 m tới 80/120/160/200 m theo tier, kiểm bằng ảnh QA (chưa VAT, CR-11)" }
  - { id: c8, desc: "Game mẫu một zone từ mô tả của Huy", result: dat, evidence: "games/lu-khach-khoi-vuong: brief Huy duyệt 08/12; 15 asset khối + bóng đêm; 20 điểm tương tác; nơi trú 3 bước (visibleIf), ruộng, hang quặng, tàn tích; chu kỳ ngày đêm 12 phút; build 16 bước đạt; chạy cục bộ không lỗi" }
  - { id: c9, desc: "Kiểm thử, ngân sách", result: dat, evidence: "pnpm test 570/570 (1 test chậm chỉ quá giờ khi chạy song song, chạy riêng qua), lint, tsc, depcruise, format; pytest, ruff; Unity EditMode 97/97; player 9,26 MB / 10 MB" }
manualChecks:
  - { id: c1, desc: "A56: tam giác đỉnh ≤ 650k (trisMax trong perf-gon)" }
  - { id: c2, desc: "A56: navOver100 = 0" }
  - { id: c6, desc: "A56: số đo 4 tier (Thấp, Vừa, Cao, Tối đa)" }
  - { id: c10, desc: "A56: chơi thử game mẫu" }
  - { id: m1, desc: "Duyệt CR-11 và phần hoãn" }
risks:
  - "Game mẫu lộ 2 lỗi engine có từ trước, đã sửa: đồ bố trí vẽ instanced bỏ qua biến đổi node của glb lượng tử hoá (vật > ~1 m co lại, từ E4); bóng nướng lật bắc nam ở player (từ E5). Sau sửa, bóng cây và nhà của game thử E5/E6 cũng đổi chỗ (về đúng): cần nhìn lại trên A56."
  - "Bot game mẫu: 1 trong 3 cặp chạy lệch 3 m (2078 / 2081 m), 0 kẹt. Đã cho bot đặt lại giờ ngày đêm và động vật lúc bắt đầu; phần còn lại nghi NavMesh đồ bố trí dựng theo thời gian thực làm đường đuổi của bóng đêm khác nhau. Xem tiếp ở E8."
  - "NavMesh chưa cập nhật khi vật visibleIf hiện ra (nơi trú dựng xong, thú vẫn đi xuyên; người chơi va chạm đúng)."
  - "Đo trên máy dev bằng SwiftShader quá chậm (1 khung / 20 s), mọi số hiệu năng chờ A56."
proposal: "Đề xuất QUA G-E7 khi có số A56 (c1, c2, c6) và Huy chơi thử (c10), duyệt CR-11."
huyGate: { by: Huy, at: 2026-12-09T09:00, note: "Duyệt (G-E7 và CR-11)" }
conditions: ["Số A56 4 tier (c1 tam giác ≤ 650k, c2 navOver100 = 0, c6) gửi ở đầu E8", "Bot game mẫu: 1/3 cặp lệch 3 m", "NavMesh cập nhật khi vật visibleIf hiện ra"]
status: da_qua
---

# Báo cáo cổng G-E7 (đã qua có điều kiện 09/12/2026)

Đích (SRS-00 §4.3): tối ưu theo tier; SRS-05 FR-CHR-22; BO-04, BO-05 trên A56; điều kiện G-E6 (tam giác, NavMesh lúc chơi, bot kẹt, ảnh QA).

## Phiếu E7

T-0061 (điều kiện G-E6), T-0062 (vật liệu, bộ nhớ theo tier), T-0063 (đám đông xa), T-0064 (game mẫu một zone). Lệch tài liệu: `docs/CR/CR-11-LECH-TAI-LIEU-E7.md`.

## Cách đo c1, c2, c6, c10 (Huy)

1. Claude chép `engine/unity/Build/stage-e7` lên poc (tên `gamestudio-e7`), khi Huy cho phép.
2. A56: mở `…/gamestudio-e7/?perf=1&tier=<thap|vua|cao|toi_da>&manifest=pkg-khoi/manifest.json`, đi 20 s, gửi dòng JSON perf-gon (nút Gọn).
3. Mở lại không có `?perf=1`: chặt gỗ, nhặt đá, làm rìu ở bàn chế tạo, dựng khung nơi trú phía đông nam lửa trại; chờ đêm (khoảng 6 phút) xem bóng đêm đuổi, chạy về lửa trại.
