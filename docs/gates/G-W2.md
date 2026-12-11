---
gate: G-W2
date: 2026-12-09
autoChecks:
  - { id: c1, result: dat, evidence: "web/worker/src/worker.test.ts (10): argv không shell, ưu tiên, build xong + output + cache lần hai, fail_data không thử lại, fail_env thử lại 30 s tối đa 2 lần, huỷ SIGTERM → DaHuy, lease hết hạn → Cho, doctor không đạt → không nhận job, purge; jobs.test.ts: 202 + job trùng đầu vào trả job cũ, SSE ?poll=1 thấy job.created/job.done" }
  - { id: c2, result: dat, evidence: "jobs.test.ts: mốc 20 full còn lại patch, đọc lại đúng hash; dòng thời gian, khác biệt, đặt tên/gắn sao; AC-08-08 khôi phục → mốc mới nguồn restore, lịch sử giữ nguyên" }
  - { id: c3, result: dat, evidence: "ai-gateway server.test.ts AC-08-07: 80% → quota_warn, vượt → 429 ERR-WEB-05, audit quota_block, thông báo người dùng + quản trị, không ghi thêm usage; jobs.test.ts: job thứ 3 → 429 + quota_block, số game chạm hạn → nhân bản 429, /api/me/usage" }
  - { id: c4, result: dat, evidence: "status.test.ts (5): ChoXacNhanBrief/ChuaBuild + tóm tắt tiếng Việt, đệm, dryRun bước cũ, thẻ thư viện stage + lọc Đang dở, cache index của worker; worker.test.ts nâng cấp → upgrade_candidates" }
  - { id: c5, result: dat, evidence: "admin-ops.test.ts (6): không phải quản trị → 403; cảnh báo worker mất nhịp + sao lưu quá hạn; huỷ/thử lại kèm lý do + kiểm toán + thông báo; CSV BOM chống công thức; thông báo hệ thống; hạn mức có hiệu lực ngay" }
  - { id: c6, result: dat, evidence: "preview.test.ts (5): bản build mới nhất + player cùng engineVersion; tệp gói cần quyền, .br content-encoding, chặn ../; token /m/ → player có perfpost, hết hạn 410; COOP/COEP; Unity EditorBridgeReceiver + test EditMode viết sẵn (chạy ở m1)" }
  - { id: c7, result: dat, evidence: "web/deploy/backup/{pg-dump.sh,restic-objects.sh,restore-drill.md}; nhịp ops_heartbeats; admin-ops.test.ts cảnh báo backup_late. Chưa chạy trên máy chủ (m2)" }
  - { id: c8, result: dat, evidence: "lint 0 lỗi; tsc gốc + web/app sạch; depcruise 0 vi phạm (388 mô-đun); vitest web 88/88; pnpm test toàn repo 646 đạt, 6 lỗi môi trường cloud có từ trước (thiếu ktx, Blender), không liên quan W2" }
manualChecks:
  - { id: m1, desc: "Unity EditMode + build WebGL trên máy Huy; chép player vào public/engine/0.1.0", result: dat, evidence: "10/12 trên máy Huy (lượt chạy của W4 trên main đã gồm mã W2): EditMode 109/109 (gồm EditorBridgeTests), build WebGL Succeeded, player 9,28 MB ≤ 10, check-local DangChay, player chép vào kho Studio cục bộ public/engine/0.1.0 (G-W4 m1)" }
  - { id: m2, desc: "Compose trên máy chủ poc + Google OAuth + tên miền; Dockerfile.worker dựng được, doctor worker đạt" }
  - { id: m3, desc: "Mô tả → xem trước một zone trên web và điện thoại; số đo A56", result: mot_phan, evidence: "10/12 Studio cục bộ trên máy Huy (main d37c1ab, game thu-w4-pr8): Xem trước tới DangChay, đổi giờ 4 mốc không nạp lại, lớp số đo (58,7 fps, 16 draw, 89k tri, 58 MB); QR → /m/<token> giả lập 412×915 tới DangChay, 0 tệp lỗi sau 3 sửa (khoá xem trước cục bộ, maxParamLength 512, nhóm rate read cho /api/preview, PR 9). Còn: mở trên A56 thật (cần Studio công khai, m2). Lỗi nhỏ: tab Tiến độ báo cần build lại z1 ngay sau build; khung Xem trước lệch xuống" }
  - { id: m4, desc: "Duyệt CR-14, ADR-039", result: dat, evidence: "Huy 10/12/2026 \"Làm luôn cho ca 4 việc trên\"; đã áp: DDD-08 1.2, TSD-08 1.5, TSD-00 1.6, SRS-08 1.4, SRS-07 1.1, SRS-00 1.7; truy vết sạch" }
risks:
  - "Dockerfile.worker chưa dựng thử (Docker Hub 429 ở cloud): đường tải Blender/KTX/ffmpeg hoặc cài add-on có thể cần sửa lần đầu."
  - "SSE đọc outbox mỗi 1 s mỗi kết nối: ổn ở ≤ 20 người; nhiều hơn thì gom một vòng đọc chung."
  - "Xem trước đổi zone/tier tải lại iframe (vài giây); bay tự do để W3 (CR-14 mục 4, 5)."
proposal: "Đề xuất QUA G-W2 khi m2, m3 đạt (m1, m4 đã đạt 10/12). FR-DLG-25 đã bỏ khỏi G-W2 (CR-14, SRS-00 1.7)."
status: cho_huy
---

# Báo cáo cổng G-W2 (chờ Huy)

Đích (SRS-00 §4.3): FR-WEB-06, 07, 14, 16, 18…20, 31…33, 40, 41, 44, 45, 48, 50…54, 58, 60…63, 68; FR-INT-34; FR-DLG-25;
AC-08-07, 08. "Mô tả → xem trước một zone trên web và điện thoại".

## Phiếu W2

T-0073 (lược đồ, kho đối tượng), T-0074 (hàng đợi + worker, ADR-039), T-0075 (phiên bản), T-0076 (hạn mức, thông báo),
T-0077 (tiến độ, build phần thay đổi, nâng cấp), T-0078 (quản trị vận hành), T-0079 (xem trước Unity, link điện thoại),
T-0080 (giao diện, triển khai, sao lưu). Lệch tài liệu: CR-14.

## Luồng đích

Mô tả trong chat (qua cầu nối, W1) → xác nhận brief → api tạo job build nhanh zone đầu (tier Vừa, bỏ bake, ưu tiên 100) →
worker chạy `engine build`, tải gói lên kho đối tượng → tab Xem trước nạp player `/engine/0.1.0/` với manifest bản build →
nút QR mở `/m/<token>` trên điện thoại, số đo gửi về và hiện trong lớp phủ.

## Rà soát bảo mật ngắn

- Mọi route W2 khai báo `action`; test ma trận quyền mở rộng cho route job/phiên bản. Quản trị không thành viên chỉ đọc.
- Worker gọi `engine` không qua shell, argv kiểm zone/tier theo mẫu; job không chạy mã người dùng.
- Token xem trước HMAC-SHA256 (khoá `GS_PREVIEW_SECRET` ≥ 32 ký tự), hạn 24 giờ, chỉ đọc gói của một bản build; đường
  dẫn tệp chặn `..`. Số đo điện thoại kẹp kích thước, không ghi IP.
- CSV kiểm toán chống chèn công thức. Thông báo hệ thống văn bản thuần ≤ 200 ký tự, hiện bằng text node.
- Khoá AI vẫn chỉ ở ai-gateway; hạn mức AI kiểm ở cổng trước khi gọi nhà cung cấp.

## Việc cần Huy

1. m1: chạy test EditMode + build WebGL Unity (có thể qua Remote Control), chép bản build vào `public/engine/0.1.0/`.
2. m2: Compose trên máy chủ poc theo `web/deploy/README.md` (thêm `GS_PREVIEW_SECRET`, `GS_GATEWAY_TOKEN_WORKER`), OAuth,
   tên miền, cron sao lưu theo `web/deploy/backup/restore-drill.md`.
3. m3: tạo một game, mở Xem trước trên web, quét QR bằng A56.
4. m4: duyệt CR-14, ADR-039.
