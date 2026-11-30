---
gate: G-E3
date: 2026-11-30
autoChecks:
  - { id: c1, desc: "engine build game thử đủ bước E3, tất định", result: dat, evidence: "game thử (12 bước: audio, materials, trees, world.*, terrain.*, water, vegetation, navmesh, packager) thoát 0; world-steps.test.ts hai thư mục sạch cùng outputHash" }
  - { id: c2, desc: "Gói player trong ngân sách", result: dat, evidence: "player 9,18 MB / 10 MB Brotli; lõi zone xuất phát 2,67 MB / 8 MB (T-0035)" }
  - { id: c3, desc: "Kiểm thử", result: dat, evidence: "pnpm test 543 (4 test đo thời gian chỉ trượt khi chạy song song build Unity, chạy riêng đạt); pytest 56; Unity EditMode 84/84; lint, tsc, depcruise, format" }
  - { id: c4, desc: "Baseline visual regression đầu tiên", result: mot_phan, evidence: "engine qa --visual --accept-baseline all có lý do: 4 góc; chạy lại: 2/4 góc khớp từng điểm ảnh, 2/4 lệch 0,8–2,2 % ở một vài cây gần (xem rủi ro 1)" }
  - { id: c5, desc: "engine upgrade", result: dat, evidence: "upgrade.test.ts 2/2: migrate lỗi giữ nguyên (thoát 4), --no-apply để ứng viên, áp thật giữ data.bak-*, dữ liệu không đổi → toàn cache" }
manualChecks:
  - { id: c6, desc: "A56 rừng 10.107 cây: draw call ≤ 120, tam giác ≤ 650k, fps ≥ 30 (AC-02-04, NFR-WLD-05) — đo lần 3 (30/11/2026) đạt: 104, 548k, 59,7 fps" }
  - { id: c7, desc: "A56: thấy nước, cây đung đưa, cỏ, trời và sương; đi vào thân cây bị chặn (Huy thử 30/11/2026: ok)" }
  - { id: m1, desc: "Đã duyệt (30/11/2026) CR-07 (lệch tài liệu T-0033…T-0039) và các phần hoãn: FR-WLD-34 mây/mưa/sương theo độ cao, FR-WLD-35 chỉnh màu, FR-WLD-40 credits (E4/E5)" }
a56: { lan1: { fpsAvg: 60.2, fpsP5: 51.9, trisMax: 766732, drawCallsMax: 199, wasmHeapMB: 115, note: "trước cull theo khối" }, lan2: { fpsAvg: 59.6, fpsP5: 51.9, trisMax: 766542, trisAvg: 354405, drawCallsMax: 104, loadInteractiveS: 10.4, vegetationView: "lod0 20, lod1 92, impostor 3303, chunk 21/64", framesOver100: 2, note: "cull theo khối: draw call đạt; tam giác chưa đạt → impostor tier Vừa 20 m (LOD1 tán rộng 4.498 tam giác)" }, lan3: { fpsAvg: 59.7, fpsP5: 54.8, frameMsP95: 18.25, trisMax: 547616, trisAvg: 225275, drawCallsMax: 104, loadInteractiveS: 6.8, vegetationView: "lod0 21, lod1 26, impostor 3545, chunk 23/64", framesOver100: 3, note: "AC-02-04 đạt: 10.107 cây, tam giác 548k ≤ 650k, draw call 104 ≤ 120, ~60 fps" } }
risks:
  - "Ảnh chụp SwiftShader của vài cây gần không lặp lại giữa các lần nạp player (hai trạng thái rời rạc: thân dày/mỏng hơn, lá lệch), dù biến shader (_GsTime, _GsWind = 0) và số cây theo mức (lod0 20, lod1 117) trùng nhau. Đã loại: gió/thời gian, phân loại LOD theo tư thế, cỏ theo ô, pass bóng/depth mượn Lit (đã thay bằng pass riêng, sửa 1 góc). Còn mở: thứ tự dựng mesh glTFast hoặc nạp bất đồng bộ của cây. Phiếu theo dõi: đầu E4."
  - "AC-02-04 đạt sau hai lần sửa (cull theo khối, impostor Vừa 20 m): lần 3 tam giác 548k, draw call 104. Impostor 20 m gần hơn đề xuất 30 m: cây xa đổi sang ảnh phẳng sớm hơn."
  - "A56 lần 2–3: 2–3 khung > 100 ms lúc dựng NavMesh (tile tối đa 227–290 ms) trong lúc nạp; khi chơi frameMs max 32 ms. Hoãn NavMesh ra sau làm ấm / chia tile nhỏ hơn ở đầu E4."
  - "Baseline ảnh của game thử nằm ở thư mục tạm của máy dev (game thử không trong repo)."
  - "Đổi hậu kỳ/khí quyển giờ phải đóng gói lại (packager, vài giây) thay vì chỉ runtime (CR-07)."
proposal: "Đề xuất QUA G-E3 có điều kiện: mã E3 đủ (nước, cây, rừng 10.107 cây, gió, cỏ, trời, sương, hậu kỳ, visual regression, upgrade), kiểm tự động đạt trừ c4 một phần. A56 lần 3 đạt AC-02-04 (c6). Cần ca: xác nhận nhìn thấy (c7) và duyệt CR-07 (m1). Rủi ro 1 sửa ở đầu E4 trước khi dùng visual regression làm cổng chặn."
huyConfirm: { by: Huy, at: 2026-11-30T11:31, note: "Có thấy nước, cây đung đưa, cỏ, trời và sương; đi vào thân cây bị chặn. Duyệt G-E3 và CR-07" }
status: da_qua
---

# Báo cáo cổng G-E3 (đã qua 30/11/2026)

Đích (SRS-00 §4.3): nước, thực vật, hiệu ứng; baseline visual regression; AC-02-04 (10.000 cây trong ngân sách tier Vừa).

## Phiếu E3 đã xong

T-0033 (nước), T-0034 (sinh cây Blender Sapling), T-0035 (rải thực vật, impostor, instancing, cull theo khối), T-0036 (gió, cỏ, va chạm thân cây), T-0037 (bầu trời, sương, hậu kỳ), T-0038 (visual regression `engine qa --visual`), T-0039 (`engine upgrade`). Lệch tài liệu gom ở `docs/CR/CR-07-LECH-TAI-LIEU-E3.md`.

## Cách đo c6, c7 (Huy)

1. Xuất bản bản build mới có gói rừng (lệnh trong tin nhắn của Claude).
2. A56, tier Vừa, mở `…/?perf=1&manifest=pkg/manifest.json`, chơi 1–2 phút trong rừng; gửi JSON perf (cần `trisMax`, `drawCallsMax`, `extra.vegetationView`).
3. Nhìn: nước, cây đung đưa, cỏ, trời, sương; thử đi vào thân cây gần.