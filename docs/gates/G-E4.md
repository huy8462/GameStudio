---
gate: G-E4
date: 2026-11-30
autoChecks:
  - { id: c1, desc: "AC-03-01 nhập chum CC0", result: dat, evidence: "asset-import.test.ts: pivot giữa đáy, cao 0,6 m, LOD 100/40/15 %, provenance URL + CC0-1.0, bản ghi Nhap" }
  - { id: c2, desc: "AC-03-02 CC-BY-NC bị từ chối", result: dat, evidence: "asset-import.test.ts: ERR-AST-02 có lý do, registry rỗng; miền ngoài danh sách → ERR-AST-01" }
  - { id: c3, desc: "AC-03-03 nhà một gian 10 seed", result: dat, evidence: "asset-forge.test.ts: 10 glb khác nhau, provenance generator hợp lệ, không sửa mã" }
  - { id: c4, desc: "AC-03-04 thiếu provenance → Fail chỉ rõ asset", result: dat, evidence: "asset check + bước placement: 'prop-chum-a@1 (thiếu tệp provenance)'" }
  - { id: c5, desc: "AC-03-05 4096² → 2048² KTX2 tier Vừa", result: dat, evidence: "textures.test.ts: full 2048², lõi 1024² ETC1S" }
  - { id: c6, desc: "AC-03-06 tượng rủi ro cao 2 vòng duyệt", result: dat, evidence: "review.test.ts: vòng 1 vẫn ChoDuyet, vòng 2 DaDuyet; cần turntable 4 góc + thông số; turntable 10 asset qua player (assets/turntable/grid.png)" }
  - { id: c7, desc: "Bố trí theo luật + đặt tay, tất định", result: dat, evidence: "placement.test.ts 3/3; game thử: nhà, chum, đá, hàng rào" }
  - { id: c8, desc: "6 họ khung xương, ≥ 2 loài/họ, đủ clip", result: dat, evidence: "creature.test.ts: 12 loài (Blender thật), clip tối thiểu SRS-05 §2.2" }
  - { id: c9, desc: "AC-05-02 chó vàng bằng JSON + màu", result: dat, evidence: "data/entities/animals/cho-vang.json (animal/1) → bước animals → AnimalSystem; thấy trong player cục bộ" }
  - { id: c10, desc: "Kiểm thử, ngân sách", result: dat, evidence: "xem mục Kiểm thử; player 9,18 MB; lõi zone 3,51 MB / 8 MB; visual regression 3 lần liền đạt 4/4 góc" }
manualChecks:
  - { id: c11, desc: "A56 rừng + cỏ + bố trí + 27 động vật: fps ≥ 30, draw call ≤ 120, tam giác ≤ 650k" }
  - { id: c12, desc: "A56: thấy nhà, chum, đá, hàng rào; động vật đi lại, chuyển dáng mượt" }
  - { id: m1, desc: "Duyệt CR-08 và phần hoãn" }
a56: { lan1: { fpsAvg: 59.6, fpsP5: 51.9, frameMsP95: 19.25, trisMax: 650459, trisAvg: 262310, drawCallsMax: 357, drawCallsAvg: 275, loadInteractiveS: 11.0, placement: 76, animals: 27, navmeshFramesOver100: 2, note: "gói đúng (có cỏ): draw call vượt 120 → động vật một vật liệu bảng màu, tắt bóng con nhỏ, ẩn > 60 m; địa hình không đổ bóng; chờ đo lần 2" }, lan2: { fpsAvg: 60.1, fpsP5: 54.8, frameMsP95: 18.25, frameMsMax: 22, trisMax: 643184, trisAvg: 249360, drawCallsMax: 188, drawCallsAvg: 132, loadInteractiveS: 17.8, navmeshFramesOver100: 2, note: "sau sửa: draw call 357 → 188 (tb 275 → 132), vẫn > 120; tam giác 643k ≤ 650k; ~60 fps, khung chậm nhất khi chơi 22 ms" } }
risks:
  - "Phát hiện ở E4: lệnh qa/visual và bản poc E3 (stage-e3) lấy nhầm gói packager cũ ngày 29/11 10:13 (trước T-0036, T-0037): baseline E3 và số đo A56 lần 2–3 là của gói chưa có cỏ, chưa có runtime (hậu kỳ, sương theo dữ liệu). Đã sửa (chọn gói mới nhất theo thời điểm). Số A56 ở E4 sẽ là số đầu tiên có cỏ thật."
  - "A56 lần 1: tam giác 650.459 chạm ngưỡng 650k khi có cỏ (E3 đo 548k là gói chưa có cỏ); NavMesh lát 16 m không giảm khung khựng (200 ms, 2 khung > 100 ms, tile người chơi 1,8 s) — cần dựng NavMesh ngoài luồng chính hoặc nướng sẵn (E6)."
  - "Lỗi số đo lod0Sum (JSON sai) làm dừng player khi báo perf/view; đã sửa trước khi đóng gói stage-e4."
  - "Động vật hành vi tối giản (chưa graph, chưa IK chân); mô hình khối low-poly chưa qua style bible."
  - "Ánh sáng turntable thủ tục, chưa HDRI studio; chưa ảnh trong cảnh."
proposal: "Đề xuất QUA G-E4 có điều kiện: mọi AC tự kiểm đạt; A56 ~60 fps, tam giác 643k đạt, draw call 188 (tb 132) chưa đạt 120 → phiếu đầu E5 gộp khối địa hình lõi (64 lưới riêng) và vật liệu đồ bố trí, đo lại; NavMesh khựng lúc nạp xử lý ở E6. Cần Huy duyệt CR-08."
huyConfirm: { by: Huy, at: 2026-11-30T22:20, note: "Duyệt G-E4 có điều kiện như trên và duyệt CR-08, sang E5" }
conditions: ["Phiếu đầu E5: gộp khối địa hình lõi và vật liệu đồ bố trí, đo lại A56 draw call ≤ 120", "NavMesh khựng lúc nạp: E6"]
status: da_qua
---

# Báo cáo cổng G-E4 (đã qua có điều kiện 30/11/2026)

Đích (SRS-00 §4.3): bố trí (FR-WLD-25…27), asset 3D (FR-AST-01…13, 31…33, 35), khung xương, mô hình, animation (FR-CHR-10, 24, 25, 30, 36, 39, 41); AC-03-01…06, AC-05-02.

## Phiếu E4

T-0040 (việc mang sang E3), T-0041 (nhập CC0), T-0042 (asset-forge), T-0043 (kit-builder, hữu cơ), T-0044 (turntable, duyệt), T-0045 (bố trí), T-0046 (6 họ khung xương), T-0047 (động vật theo dữ liệu). Lệch tài liệu: `docs/CR/CR-08-LECH-TAI-LIEU-E4.md`.

## Cách đo c11, c12 (Huy)

1. Claude chép bản build `engine/unity/Build/stage-e4` lên poc (tên `gamestudio-e4`).
2. A56, tier Vừa, mở `…/gamestudio-e4/?perf=1&manifest=pkg/manifest.json`, chơi 1–2 phút quanh điểm xuất phát (nhà phía bắc, chum, gà, chó, người), gửi JSON perf.