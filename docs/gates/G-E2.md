---
gate: G-E2
date: 2026-11-29
autoChecks:
  - { id: c1, desc: "engine doctor (unity + 6 gói, ffmpeg aac)", result: dat, evidence: "engine doctor --json: ok=true, 27/30 ok, 3 khoá tuỳ chọn thiếu (T-0023)" }
  - { id: c2, desc: "engine build game mẫu đủ bước, tất định", result: dat, evidence: "world-steps.test.ts: 9 bước, hai thư mục sạch cùng outputHash" }
  - { id: c3, desc: "Gói player trong ngân sách", result: dat, evidence: "game mẫu tier Vừa: lõi zone xuất phát 2,28 MB / 8 MB; texture lõi ≤ 1024 ETC1S; player 9,17 MB / 10 MB" }
  - { id: c4, desc: "Kiểm thử", result: dat, evidence: "pnpm test 530/530; pytest 56; Unity EditMode 77/77; lint, tsc, depcruise, format" }
  - { id: c9, desc: "AC hoãn từ E1", result: mot_phan, evidence: "AC-CR01-06 đạt (T-0032); AC-01-05 đạt cơ chế, phần lighting chờ lighting.bake (E5)" }
manualChecks:
  - { id: c5, desc: "A56 4G 9 Mbps: lần đầu ≤ 20 s, đã cache ≤ 10 s (NFR-RTM-01)" }
  - { id: c6, desc: "A56: fps ≥ 30, khung dài khi nạp zone trong OIT-CHR-01" }
  - { id: c7, desc: "A56: đi lại một zone (Huy thử 29/11/2026: ok)" }
  - { id: c8, desc: "A56: splat 4 lớp, HDRI, âm nền (Huy thử 29/11/2026: ok)" }
  - { id: m1, desc: "Chấp nhận lệch tài liệu T-0023…T-0032 (gom thành change request) và AC-01-05 theo T-0032" }
a56: { pending: "chờ JSON ?perf=1 trên 4G 9 Mbps: lần đầu và đã cache" }
risks:
  - "Chưa đo thời gian tải trên 4G giả lập với gói thật (POC-U1 đo cảnh POC: 17,5 s lần đầu, 8,3 s đã cache)."
  - "Lỗi WebGL headless 'texture format và sampler type' có từ T-0022, chưa rõ nguồn (không thấy trên A56)."
  - "Nhiều lệch tài liệu tích luỹ (manifest.environment, manifest.audio, LOD1 lõi, tên module) cần một change request gom."
proposal: "Chờ số đo c5, c6 trên A56. Đạt thì đề xuất QUA G-E2 và bắt đầu E3 (water, vegetation, fx)."
status: cho_xac_nhan
---

# Báo cáo cổng G-E2 (nháp, chờ đo A56)

Đích (SRS-00 §4.3): đi lại được một zone trên A56 trong ngân sách; cộng hai AC hoãn từ E1.

## Phiếu E2 đã xong

T-0018 (âm thanh AAC), T-0019 (NavMesh theo ô), T-0020 (texture lõi ≤ 1024), T-0021 (làm ấm shader), T-0022 (khung Unity), T-0023 (doctor unity), T-0024 (skill engine-unity-*), T-0025 (materials), T-0026 (packager manifest), T-0027 (C# rng/expr), T-0028 (người chơi, collider LOD1), T-0029 (splat 4 lớp), T-0030 (HDRI), T-0031 (âm nền trong player), T-0032 (impact, phiên bản dữ liệu, xuất bản lần hai).

## Cách đo c5, c6 (Huy)

1. Chép bản build có gói: `.\engine\unity\dev\publish-poc.ps1 -Src engine\unity\Build\player -Name gamestudio-player-goi`.
2. Chrome Android trên A56, DevTools từ xa, Network throttling 9 Mbps (4G), xoá dữ liệu trang, mở `…/gamestudio-player-goi/?perf=1&manifest=pkg/manifest.json`; ghi `loadMs.interactive` (lần đầu).
3. Mở lại (đã cache player), ghi lần hai. Gửi hai JSON perf.
