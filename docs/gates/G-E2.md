---
gate: G-E2
date: 2026-11-29
autoChecks:
  - { id: c1, desc: "engine doctor (unity + 6 gói, ffmpeg aac)", result: dat, evidence: "engine doctor --json: ok=true, 27/30 ok, 3 khoá tuỳ chọn thiếu (T-0023)" }
  - { id: c2, desc: "engine build game mẫu đủ bước, tất định", result: dat, evidence: "world-steps.test.ts: 9 bước, hai thư mục sạch cùng outputHash" }
  - { id: c3, desc: "Gói player trong ngân sách", result: dat, evidence: "game mẫu tier Vừa: lõi zone xuất phát 2,28 MB / 8 MB; texture lõi ≤ 1024 ETC1S; player 9,17 MB / 10 MB" }
  - { id: c4, desc: "Kiểm thử", result: dat, evidence: "pnpm test 530/530; pytest 56; Unity EditMode 77/77; lint, tsc, depcruise, format" }
  - { id: c9, desc: "AC hoãn từ E1", result: mot_phan, evidence: "AC-CR01-06 đạt (T-0032); AC-01-05 đạt cơ chế, phần lighting chờ lighting.bake (E5)" }
  - { id: c5, desc: "A56: lần đầu ≤ 20 s, đã cache ≤ 10 s (NFR-RTM-01)", result: dat, evidence: "docs/gates/G-E2/a56-lan-dau.json: interactive 11,8 s; a56-da-cache.json: 4,9 s" }
  - { id: c6, desc: "A56: fps ≥ 30, OIT-CHR-01", result: dat, evidence: "fps tb 62,6 / 60,1, p5 54,8; khung > 33 ms khi nạp zone 2 / 1 (≤ 5), > 100 ms 0; startupMax 95 / 55 ms" }
manualChecks:
  - { id: c7, desc: "A56: đi lại một zone (Huy thử 29/11/2026: ok)" }
  - { id: c8, desc: "A56: splat 4 lớp, HDRI, âm nền (Huy thử 29/11/2026: ok)" }
  - { id: m1, desc: "Chấp nhận lệch tài liệu T-0023…T-0032 (gom thành change request) và AC-01-05 theo T-0032" }
a56: { loadFirstS: 11.8, loadCachedS: 4.9, fpsAvg: 62.6, fpsP5: 54.8, frameMsP95: 18.25, drawCallsMax: 32, trisMax: 19442, wasmHeapMB: 96, browser: "Samsung Internet 31 (Chromium 148)" }
risks:
  - "Đo bằng Samsung Internet 31 (như G-E0 m1), không phải Chrome Android; điều tiết 4G 9 Mbps do Huy đặt (chưa ghi trong JSON)."
  - "Cảnh mẫu nhẹ (32 draw call, 19k tri, 1 zone 500 m): chưa thử ngân sách 120 draw / 650k tri với cảnh đầy đủ (E3 thêm nước, cây)."
  - "perf.audio báo hz 0, lenS 0: trên Web, AudioClip chưa có thông số lúc ghi số đo (trình duyệt giải mã bất đồng bộ); vòng lặp dựa vào loopPoints của sidecar, Huy nghe thử đạt."
  - "Lỗi WebGL headless 'texture format và sampler type' có từ T-0022, chưa rõ nguồn (không thấy trên A56)."
  - "Nhiều lệch tài liệu tích luỹ (manifest.environment, manifest.audio, LOD1 lõi, tên module) cần một change request gom."
proposal: "Đề xuất QUA G-E2: mọi điều kiện tự kiểm và đo A56 đạt (lần đầu 11,8 s / 20, đã cache 4,9 s / 10, ~60 fps). Cần Huy xác nhận m1 (lệch tài liệu T-0023…T-0032 gom thành CR; AC-01-05 phần lighting kiểm lại ở E5) và việc đo bằng Samsung Internet. Sau đó bắt đầu E3 (water, vegetation, fx)."
huyConfirm: { by: Huy, at: 2026-11-29T14:12, note: "Đồng ý qua G-E2: chấp nhận đo bằng Samsung Internet, AC-01-05 phần lighting kiểm lại ở E5, lệch tài liệu T-0023…T-0032 gom thành change request" }
status: da_qua
---

# Báo cáo cổng G-E2 (đã qua 29/11/2026)

Đích (SRS-00 §4.3): đi lại được một zone trên A56 trong ngân sách; cộng hai AC hoãn từ E1.

## Phiếu E2 đã xong

T-0018 (âm thanh AAC), T-0019 (NavMesh theo ô), T-0020 (texture lõi ≤ 1024), T-0021 (làm ấm shader), T-0022 (khung Unity), T-0023 (doctor unity), T-0024 (skill engine-unity-*), T-0025 (materials), T-0026 (packager manifest), T-0027 (C# rng/expr), T-0028 (người chơi, collider LOD1), T-0029 (splat 4 lớp), T-0030 (HDRI), T-0031 (âm nền trong player), T-0032 (impact, phiên bản dữ liệu, xuất bản lần hai).

## Cách đo c5, c6 (Huy)

1. Chép bản build có gói: `.\engine\unity\dev\publish-poc.ps1 -Src engine\unity\Build\player -Name gamestudio-player-goi`.
2. Chrome Android trên A56, DevTools từ xa, Network throttling 9 Mbps (4G), xoá dữ liệu trang, mở `…/gamestudio-player-goi/?perf=1&manifest=pkg/manifest.json`; ghi `loadMs.interactive` (lần đầu).
3. Mở lại (đã cache player), ghi lần hai. Gửi hai JSON perf.
