---
gate: G-W4
date: 2026-12-10
autoChecks:
  - { id: c1, result: dat, evidence: "w4-publish.test.ts (ERR-WEB-10 kèm danh sách, 202 job, chỉ chủ, chưa đạt cần xác nhận); worker-w4.test.ts (bản 1 đạt có credits.json, ảnh dữ liệu nguồn không công khai; bản 2 QA Fail: n=2, changes, previous_id; QA không chạy → chưa đạt); w4.test.ts (credit theo nhóm)" }
  - { id: c2, result: dat, evidence: "w4-publish.test.ts: token một lần, chỉ hash trong CSDL, /p/ → player + manifest bản; AC-08-06 hạn 7 ngày mở sau 8 ngày → 410 HTML; requireLogin → đăng nhập; moiNhat bỏ bản chưa đạt; retarget; thu hồi; gỡ bản: lý do ≥ 10, /play 410, link của bản thu hồi, thông báo chủ" }
  - { id: c3, result: dat, evidence: "w4-publish.test.ts: danh sách thành viên, tìm email, thông báo shared, thu hồi → 404 ngay; chuyển chủ (chủ mới sai → 400, chủ cũ thành sua)" }
  - { id: c4, result: dat, evidence: "w4-library.test.ts: tải 2 phần, kiểm (asset thiếu provenance), nhập mới v1 ChoDuyet, token dùng một lần, brief suy ngược chờ cầu nối; nhập vào game: gameId khác → chan/ERR-WEB-14, khớp → diff → version 2; worker-w4.test.ts: zip export qua readSource + checkImport của engine import 0 vấn đề" }
  - { id: c5, result: dat, evidence: "w4-library.test.ts: tìm theo tag + tri, dùng lại bằng tham chiếu, xoá bị chặn khi game khác dùng, NgungDung ẩn, quản trị lọc thiếu provenance + số game dùng" }
  - { id: c6, result: dat, evidence: "w4.test.ts: mọi trường có mặc định hợp lệ, min < max, loại ảnh hưởng; gộp runtime/build; raw-json.tsx dùng firstSchemaError; tsc + vite build" }
  - { id: c7, result: dat, evidence: "docs/gates/W4-RA-SOAT-BAO-MAT.md: audit prod 0, dev còn 6 vừa/thấp (đã vá cross-spawn cao/nghiêm trọng), gitleaks sạch, OWASP Top 10, 4 điểm đã sửa" }
  - { id: c8, result: dat, evidence: "lint 0 lỗi; tsc gốc + web/app sạch; depcruise 0 vi phạm (454 mô-đun); vitest web 135/135; toàn repo 701 đạt, 6 lỗi môi trường cloud có từ trước (thiếu ktx, Blender); vite build web/app" }
manualChecks:
  - { id: m1, desc: "Unity EditMode + build WebGL (từ G-W3 m1); chép player vào public/engine/0.1.0", result: dat, evidence: "10/12 trên máy Huy: EditMode 109/109, C# W3/W4 biên dịch sạch; build WebGL Succeeded, playerMB 9,28 ≤ 10; check-local DangChay; player chép vào kho Studio cục bộ; luồng nhập → build → xuất bản → /p/<token> → chơi chạy được" }
  - { id: m2, desc: "Trên poc: xuất bản game thật, mở link 7 ngày trên A56, thu hồi → trang Link không còn hiệu lực" }
  - { id: m3, desc: "Game thứ hai trên Web Studio (CR-12): BO-01, 02, 03; BO-09" }
  - { id: m4, desc: "Duyệt CR-16, CR-17 (và CR-13…15, ADR-039 nếu chưa)" }
risks:
  - "QA nhẹ trong job publish cần player Unity trong ảnh worker; thiếu thì mọi bản là 'chưa đạt' tới khi chủ game xác nhận."
  - "engine publish chạy gitleaks: ảnh worker (Dockerfile.worker) phải có gitleaks."
  - "Job asset (nhập URL, forge) và áp nóng world.json trong player vẫn chưa có (CR-16 mục 15, 18)."
  - "Khi thử m1 phát hiện 3 lỗi nhập gói/build (provenance bố cục engine, trạng thái brief, bỏ bake lần đầu): đã sửa ở T-0096, CR-17."
  - "Mở Studio ra ngoài cần DNS tên miền con + OIDC Google; thiếu OIDC thì không ai đăng nhập được (đăng nhập dev tự tắt khi PUBLIC_ORIGIN là https)."
proposal: "Đề xuất QUA G-W4 khi m2, m3 đạt và Huy duyệt CR-16, CR-17. FR-WEB-56 đề xuất bỏ (ADR-035)."
status: cho_huy
---

# Báo cáo cổng G-W4 (chờ Huy)

Đích (SRS-00 §4.3): SRS-08 FR-WEB-29, 34…39, 55…57, 59, 64…67, 69; SRS-01 FR-INT-32 (web); SRS-02 FR-WLD-36, 38; SRS-03
FR-AST-30, 36…38; AC-08-06; NFR-WEB-09; BO-09; game thứ hai trên Web Studio, BO-01, 02, 03 (CR-12).

## Phiếu W4

T-0089 (xuất bản + credit), T-0090 (link chơi thử, kiểm duyệt), T-0091 (chia sẻ, chuyển chủ), T-0092 (xuất/nhập gói, brief
suy ngược), T-0093 (kho asset chung), T-0094 (JSON thô, editor môi trường), T-0095 (rà soát bảo mật). Lệch: CR-16.

## Luồng đích

Tab "Chia sẻ & xuất bản" → Xuất bản bản mới (asset thiếu nguồn gốc thì chặn, kèm danh sách) → job publish: engine publish
→ QA nhẹ → `/play/<publicId>/` bất biến + credit → (chưa đạt: "Vẫn xuất bản") → Tạo link (hạn, cần đăng nhập, cố định hoặc
mới nhất) → người chơi mở `/p/<token>` trên điện thoại → player Unity nạp manifest của bản. Thư viện → Nhập gói → kiểm →
game mới → "Suy brief nháp" qua cầu nối → xác nhận → build.

## Không làm ở W4

FR-WEB-56 (không áp dụng, ADR-035); job asset nhập URL/forge (EP-WEB-22, 23); áp nóng world.json trong player; gộp asset
trùng sha256 khi nhập.
