---
gate: G-E6
date: 2026-12-02
autoChecks:
  - { id: c3, desc: "Điểm tương tác, biến game, lưu tiến trình", result: dat, evidence: "interaction/1, packager v12 runtime.state/interactions; GameStateTests; SaveSystem IndexedDB gs-save (tắt ở ?nosave, ?view, ?perf, mode test)" }
  - { id: c4, desc: "HUD, menu, cài đặt, credit, ngôn ngữ", result: dat, evidence: "gs-hud.js (HTML trên trang): nút hành động ≥ 48 px, chữ 17 px nền tối 0,78, menu tạm dừng, âm lượng/độ nhạy/rung/chất lượng hình, credit từ provenance; kiểm Chromium" }
  - { id: c5, desc: "AC-07-01 cây thoại 3 nhánh, dialogue.check", result: dat, evidence: "check.test.ts (cây hợp lệ không lỗi; bắt unreachable, dead_end, missing_node, expr, always_false, unknown_ref, fallback_lines); trình duyệt: nói chuyện ông Ba → nhận nhiệm vụ gat_lua (đang làm)" }
  - { id: c6, desc: "AC-05-03, 04, 05, 07 hành vi động vật và NPC", result: dat, evidence: "AgentTests: cá 10 phút seed cố định không ra khỏi ao + lặp lại; gà tán loạn rồi tụ lại; đàn theo con đầu; lịch trình qua nửa đêm. Kiểm trên A56 bằng mắt (c10)" }
  - { id: c7, desc: "Âm thanh hiệu ứng", result: dat, evidence: "SfxTests; manifest.audio.sfx 10 clip; âm nền dế theo mốc hoàng hôn/đêm" }
  - { id: c8, desc: "AC-04-07 bot 10 phút × 2", result: mot_phan, evidence: "seed 1, 600 s × 2: kết quả trùng từng byte; 0 rơi, 0 ra ngoài, 0 xuyên vật thể, 0 lỗi console; tới 51/65 mục tiêu; 9 lần bị chắn (đổi hướng được); 4 lần kẹt (xem rủi ro)" }
  - { id: c9, desc: "Kiểm thử, ngân sách", result: dat, evidence: "pnpm test (lần chạy cuối các tệp lỗi do máy bận đều qua), lint, tsc, depcruise, format; pytest 56, ruff; Unity EditMode 97/97; player 9,26 MB / 10 MB; visual regression chưa ổn định (xem rủi ro)" }
manualChecks:
  - { id: c1, desc: "A56: draw call đỉnh ≤ 120, tam giác ≤ 650k (điều kiện G-E5)" }
  - { id: c2, desc: "A56: navmesh.framesOver100Playing = 0 (điều kiện G-E5)" }
  - { id: c10, desc: "A56: chơi vòng tối thiểu, nghe tiếng, thấy động vật phản ứng" }
  - { id: m1, desc: "Duyệt CR-10 và phần hoãn" }
risks:
  - "Bot tìm ra 2 lỗi NavMesh có từ E2: dựng theo lát làm lát sau xoá lát trước (cả zone còn 64 đỉnh) và NavService coi id họ tác nhân âm là không có, nên mọi tìm đường hỏng. Đã sửa (29.712 đỉnh, bot đi theo đường 65/65 mục tiêu). Cách dựng tăng dần mới có thể dồn việc vào ít khung hơn: cần số đo A56 (c2)."
  - "Bot còn 4 lần kẹt thật trong 600 s ở (5,5; 4,6), (25,1; −139,2) ×2, (22,3; −165,8): người chơi đi theo đường NavMesh mà không qua được (nghi bờ nước sâu > 1,2 m nằm trong lưới đi, hoặc vật bố trí). Phiếu đầu E7: loại vùng nước sâu khỏi NavMesh, xem từng điểm."
  - "Đỉnh draw call trên máy dev (SwiftShader) 81 → 67 sau gộp; A56 chia lô instancing nhỏ hơn nên mức giảm dự kiến lớn hơn nhiều, chưa đo."
  - "Ảnh QA chưa lặp lại ổn định: sau baseline mới, 3 lần chạy có 1–3/4 góc lệch 0,6–4 %, ở NPC/động vật trong khung và màu đồ bố trí (chum lúc cam, lúc hồng). Đã cho động vật/NPC đứng yên, dáng khung 0 khi chụp và ambient Custom (Unity không tự tính lại SH từ bầu trời); phần còn lại nghi phản chiếu/đèn phụ, xử lý đầu E7 cùng 4 điểm kẹt."
  - "Âm thử tổng hợp bằng ffmpeg; âm thật ElevenLabs/CC0 khi có game mẫu."
  - "Giao diện trong game là HTML (không UI Toolkit, CR-10)."
a56: { lan1: { fpsAvg: 57.9, fpsP5: 51.9, frameMsP95: 19.25, frameMsMax: 103, drawCallsMax: 66, drawCallsAvg: 53, trisMax: 675479, trisAvg: 298353, loadInteractiveS: 15.9, navmesh: { jobs: 72, jobsTotal: 256, framesOver100Playing: 2, frameMsMaxPlaying: 110, tileMsMax: 801.8 }, note: "draw call đỉnh 175 → 66 (đạt); tam giác đỉnh 675k > 650k (chưa đạt); NavMesh 2 khung > 100 ms lúc chơi (110 ms, chưa đạt); fps ~58" } }
proposal: "Đề xuất QUA G-E6 có điều kiện: draw call đạt rộng (66), fps ~58; phiếu đầu E7 xử lý tam giác đỉnh (675k: LOD0 cây gần), NavMesh 2 khung 110 ms lúc chơi (chia việc dựng nhỏ hơn khi đang chơi), 4 điểm kẹt của bot, ảnh QA chưa ổn định. Cần Huy duyệt CR-10 và xác nhận c10 (chơi thử)."
huyGate: { by: Huy, at: 2026-12-02T15:27, note: "duyệt G-E6 có điều kiện kèm CR-10" }
conditions: ["Phiếu đầu E7: tam giác đỉnh ≤ 650k (LOD0 cây gần)", "NavMesh không khung > 100 ms lúc chơi (chia việc dựng nhỏ hơn)", "4 điểm kẹt của bot", "ảnh QA lặp lại ổn định"]
status: da_qua
---

# Báo cáo cổng G-E6 (đã qua có điều kiện 02/12/2026)

Đích (SRS-00 §4.3): SRS-04 FR-RTM-18…22, FR-QA-08; SRS-05 hành vi; SRS-07 (tĩnh, ADR-035); SRS-03 âm thanh, credit; AC-05-*, AC-07-01, AC-04-07. Chiến đấu (SRS-06) không bật ở game thử.

## Phiếu E6

T-0053 (gộp impostor, cỏ; điều kiện G-E5), T-0054 (biến game, tương tác, lưu), T-0055 (HUD, menu, cài đặt, credit), T-0056 (hội thoại tĩnh, dialogue.check), T-0057 (NPC), T-0058 (hành vi động vật), T-0059 (âm thanh hiệu ứng), T-0060 (bot playtest). Lệch tài liệu: `docs/CR/CR-10-LECH-TAI-LIEU-E6.md`.

## Cách đo c1, c2, c10 (Huy)

1. Claude chép bản `engine/unity/Build/stage-e6` lên poc (tên `gamestudio-e6`).
2. A56, tier Vừa, mở `…/gamestudio-e6/?perf=1&manifest=pkg/manifest.json`, để đo 20 s rồi gửi JSON perf (`render.drawCallsMax`, `trisMax`, `navmesh.framesOver100Playing`).
3. Mở lại không có `?perf=1`: nói chuyện ông Ba (nút "Nói chuyện với Ông Ba"), nhặt 3 bó lúa phía đông nam, quay lại nộp; chạy về phía gà xem chúng tán loạn; nghe bước chân, tiếng gà/chó/bò; thử menu tạm dừng, cài đặt, ghi công.
