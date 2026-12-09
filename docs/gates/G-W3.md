---
gate: G-W3
date: 2026-12-09
autoChecks:
  - { id: c1, result: dat, evidence: "web/api/src/editor.test.ts: khoá 423 kèm tên, nhịp, hết hạn, chủ lấy quyền sau ân hạn 10 s; PATCH tự nhận khoá; 409 lệch phiên bản; 422 chỉ trường; gộp mốc < 60 s cùng người; cảnh báo ngân sách; permissions.test.ts gồm route editor" }
  - { id: c2, result: dat, evidence: "engine/intake/src/propose/propose.test.ts (7): kiểm thao tác, tham chiếu, phụ thuộc kéo theo, thay đổi lớn; editor.test.ts: đề xuất chỉ áp sau Duyệt, duyệt một phần, Bỏ, HetHan khi đổi phiên bản, brief vN+1; intake.test.ts: hỏi → trả lời không tạo đề xuất" }
  - { id: c3, result: dat, evidence: "editor.test.ts: đăng ký asset → tin chat + thông báo; từ chối thiếu lý do → ERR-AST-08; rủi ro cao 2 vòng; duyệt lưới; lịch sử" }
  - { id: c4, result: dat, evidence: "web/shared/src/editor/editor.test.ts (8): hoàn tác/làm lại, tự lưu 2 s, rebase khi 409, xung đột, tự cắt đa giác, CSV cân bằng; tsc + vite build web/app" }
  - { id: c5, result: dat, evidence: "Bảng NPC (lịch, tuần tra chạm cảnh, tua giờ, đặt lại seed), động vật, chiến đấu (schema npc/animal thêm combat + invulnerable), cân bằng CSV, hội thoại (kiểm cây, nháp AI qua cầu nối); tsc + vite build" }
  - { id: c6, result: dat, evidence: "EditMode/{EditModeSystem,EditPicking,RuntimeDataApplier}.cs, PlacementSystem.Edit.cs, AnimalSystem.Live.cs; Tests/EditModeTests.cs (8) viết sẵn, chưa chạy (cần Unity, m1)" }
  - { id: c7, result: dat, evidence: "lint 0 lỗi; tsc gốc + web/app sạch; depcruise 0 vi phạm (427 mô-đun, sửa vòng kiểu quota↔server của W2); vitest web 106/106; engine intake 34/34; 6 lỗi môi trường cloud có từ trước (thiếu ktx, Blender)" }
manualChecks:
  - { id: m1, desc: "Unity EditMode + build WebGL trên máy Huy; chép player vào public/engine/0.1.0" }
  - { id: m2, desc: "Hai tài khoản trên poc: AC-08-04 khoá sửa; AC-08-03 thêm 5 con gà qua thẻ đề xuất" }
  - { id: m3, desc: "Áp nóng NPC/động vật ≤ 2 s; đo AC-08-02/BO-09" }
  - { id: m4, desc: "Duyệt CR-15 (và CR-13, CR-14, ADR-039 nếu chưa)" }
risks:
  - "Mã C# chưa biên dịch trong cloud (không có Unity): lần build đầu có thể cần sửa lỗi nhỏ."
  - "Vòng đánh dấu dùng shader URP Unlit: nếu bị lược khỏi bản build WebGL thì không hiện vòng (cây đối tượng vẫn tô)."
  - "Áp nóng chỉ NPC, động vật, thoại; khí quyển/hậu kỳ cần tải lại khung (CR-15 mục 13)."
proposal: "Đề xuất QUA G-W3 khi m1…m3 đạt và Huy duyệt CR-15. FR-DLG-30 đề xuất bỏ (ADR-035)."
status: cho_huy
---

# Báo cáo cổng G-W3 (chờ Huy)

Đích (SRS-00 §4.3): SRS-08 FR-WEB-12, 13, 15, 17, 21…28, 30; SRS-01 FR-INT-23…26, 33; SRS-03 FR-AST-34; SRS-05
FR-CHR-42…44; SRS-06 FR-CBT-28; SRS-07 FR-DLG-29…31; SRS-02 FR-WLD-37; AC-08-02…04; BO-09 phần thời gian.

## Phiếu W3

T-0081 (khoá sửa, lưu gộp 60 s), T-0082 (đề xuất thay đổi), T-0083 (duyệt asset), T-0084 (lõi editor web), T-0085 (cảnh,
vùng, vật đặt), T-0086 (NPC, động vật, chiến đấu, cân bằng), T-0087 (hội thoại), T-0088 (chế độ biên tập C#). Lệch: CR-15.

## Luồng đích

Chat "thêm 5 con gà ở sân" → cầu nối Claude Code trả đề xuất (propose/1) → máy chủ kiểm schema, tham chiếu → thẻ đề xuất
trong chat → Duyệt → mốc phiên bản nguồn chat → SSE data.version → khung xem trước áp nóng (động vật) hoặc nhãn Cần build.
Sửa tay trong không gian game: khoá sửa → bảng cảnh/NPC/động vật/hội thoại → tự lưu 2 s, gộp 60 s → áp nóng khung xem trước.
