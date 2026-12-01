---
gate: G-E5
date: 2026-12-01
autoChecks:
  - { id: c1, desc: "Điều kiện G-E4: gộp lõi địa hình, vật liệu bảng màu", result: dat, evidence: "T-0048: lõi LOD1 64 khối → 4 khối q0..q3 (terrain-merge.ts, gltf-transform join + Meshopt); asset generator một primitive một vật liệu bảng màu; world-steps.test.ts kiểm 4 khối lõi" }
  - { id: c2, desc: "FR-WLD-28 lightmap theo zone × mốc", result: dat, evidence: "lighting-bake.test.ts: 2 mốc baked → 2 KTX2 (KTX 20), mốc đêm bỏ; game thử: sáng, trưa, hoàng hôn atlas 1024², 64 mẫu, ~107 s lần đầu (máy rảnh)" }
  - { id: c3, desc: "FR-WLD-30 chỉ nướng lại mốc đổi", result: dat, evidence: "lighting-bake.test.ts: lần 2 baked 0; đổi mặt trời một mốc → baked 1; publish.test.ts: đổi giờ mốc → impact lighting.bake + packager, bake lấy cache" }
  - { id: c4, desc: "FR-WLD-29, 31 chuyển mốc, chu kỳ ngày đêm", result: dat, evidence: "TimeOfDaySystem: trộn 3 s lightmap A→B + nắng + sương, đêm tắt dần lightmap và giảm SH/phản chiếu; ?tod=, nút Đổi giờ (?todbtn=1); số đo todSwitch" }
  - { id: c5, desc: "FR-WLD-32 đèn động theo tier", result: dat, evidence: "LightsSystem + world.lights[]: tier Thấp/Vừa/Cao/Tối đa bật 0/2/4/8 đèn gần nhất trong giờ; nhấp nháy tất định; game thử 4 đèn lồng" }
  - { id: c6, desc: "Kiểm thử, ngân sách", result: dat, evidence: "xem mục Kiểm thử" }
manualChecks:
  - { id: c7, desc: "A56 AC-02-05: sáng → hoàng hôn todSwitch.maxFrameMs ≤ 50, không lỗi lightmap" }
  - { id: c8, desc: "A56 điều kiện G-E4: draw call ≤ 120, tam giác ≤ 650k, fps ≥ 30" }
  - { id: c9, desc: "Huy xác nhận bước nhảy chất lượng" }
  - { id: m1, desc: "Duyệt CR-09 và phần hoãn" }
risks:
  - "Nướng chạy CPU (Cycles): 3 mốc × 1024² × 64 mẫu ~2 phút một zone khi máy rảnh, ~5 phút khi máy bận; game nhiều zone cần chạy đêm hoặc giảm mẫu (assets/lighting/_settings.json)."
  - "Chỉ địa hình (và cỏ lấy mẫu tại gốc) nhận lightmap; cây, nhà, đồ bố trí vẫn dùng nắng thời gian thực + SH (bóng đổ của chúng lên đất đã nằm trong lightmap). Lightmap đồ tĩnh (UV2) hoãn."
  - "Một bộ lightmap toàn cục: khi nhiều zone cùng hiện chỉ zone nạp sau cùng có lightmap đúng (game thử một zone)."
  - "Ảnh QA chưa hoàn toàn tất định: lá cây (alpha clip) đôi khi lệch vài trăm điểm ảnh giữa các lần chạy (1/5 lần vượt ngưỡng 0,5 %), cùng số cây và LOD; nghi do thứ tự raster SwiftShader. Theo dõi ở E6; nếu lặp lại thì tách ngưỡng riêng cho vùng tán lá."
  - "Bảng màu 1 hàng không lũy thừa 2 làm màu sai và ảnh không tất định trên WebGL; đã đổi sang rộng 2ⁿ × cao 4 cho asset generator và sinh vật."
a56: { lan1: { fpsAvg: 60.4, fpsP5: 54.8, frameMsP95: 18.25, frameMsMax: 31, drawCallsMax: 175, drawCallsAvg: 118, setPassMax: 48, trisMax: 673264, trisAvg: 281270, loadInteractiveS: 14.4, todSwitch: { from: trua, to: hoang-hon, ms: 2994, maxFrameMs: 18.0 }, note: "c7 đạt (18 ms ≤ 50); c8: draw call tb 118 đạt, đỉnh 175 (G-E4: 188) và tam giác đỉnh 673k vượt; fps 60" } }
proposal: "Đề xuất QUA G-E5 có điều kiện: AC-02-05 đạt (khung chậm nhất khi chuyển mốc 18 ms), ~60 fps, draw call trung bình 118 ≤ 120; đỉnh draw call 175 và tam giác 673k vượt ngân sách → phiếu đầu E6 tối ưu đỉnh (cull lõi địa hình theo góc phần tư, LOD0 cây gần, gộp thêm đồ bố trí) cùng việc NavMesh khựng lúc nạp."
huyConfirm: { by: Huy, at: 2026-12-01T15:07, note: "Duyệt: xác nhận" (bước nhảy chất lượng, CR-09); c7, c8 chờ số đo A56 }
huyGate: { by: Huy, at: 2026-12-01T15:31, note: "Duyệt G-E5 có điều kiện, sang E6" }
conditions: ["Phiếu đầu E6 (T-0053): hạ đỉnh draw call ≤ 120 và tam giác ≤ 650k, đo lại A56", "NavMesh khựng lúc nạp: T-0053"]
status: da_qua
---

# Báo cáo cổng G-E5 (đã qua có điều kiện 01/12/2026)

Đích (SRS-00 §4.3): ánh sáng (FR-WLD-28…32), AC-02-05; điều kiện G-E4 (draw call ≤ 120 trên A56).

## Phiếu E5

T-0048 (gộp lõi địa hình, vật liệu bảng màu), T-0050 (bước lighting.bake; T-0049 gộp vào), T-0051 (mốc thời điểm, lightmap ở player), T-0052 (đèn động). Lệch tài liệu: `docs/CR/CR-09-LECH-TAI-LIEU-E5.md`.

## Kiểm thử

- `pnpm test` (gồm lighting.bake với Blender thật, build đủ 15 nút có lighting.bake), lint, tsc, depcruise (sửa vòng manifest ↔ vegetation), format; pytest 56, ruff.
- Unity EditMode 85/85; player 9,21 MB / 10 MB; tier Vừa 35 biến thể làm ấm (thêm `_ADDITIONAL_LIGHTS`).
- Visual regression game thử: baseline mới (bảng màu 2ⁿ × 4, lightmap trưa); chạy lại 5 lần: 4 lần qua cả 4 góc (lệch ≤ 0,3 %), 1 lần góc spawn-180 lệch 1,25 % ở các điểm lá cây (xem rủi ro).

## Cách đo c7, c8 (Huy)

1. Claude chép bản `engine/unity/Build/stage-e5` lên poc (tên `gamestudio-e5`).
2. A56, tier Vừa, mở `…/gamestudio-e5/?perf=1&todbtn=1&manifest=pkg/manifest.json`. Đứng ở điểm xuất phát, bấm "Đổi giờ" vài lần (sáng → trưa → hoàng hôn → đêm), rồi chơi 1 phút; gửi JSON perf (có `todSwitch` và `drawCallsMax`).
3. Nhìn: bóng rừng trên đất, sườn đồi sáng tối theo nắng, hoàng hôn ấm, đêm tối có đèn lồng.

## Ảnh so

`docs/gates/G-E5/` (sáng, trưa, hoàng hôn, đêm; có và không lightmap).
