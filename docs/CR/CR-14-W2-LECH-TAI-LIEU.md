# CR-14: Lệch tài liệu ở W2 Web Studio (job, xem trước, phiên bản, hạn mức, quản trị vận hành)

| Mục | Nội dung |
|---|---|
| Mã | CR-14 |
| Yêu cầu | Mã W2 (T-0073…T-0080) lệch DDD-08, TSD-08, SRS-08 ở các điểm dưới; luật CLAUDE.md số 2: không tự sửa tài liệu đã duyệt |
| Trạng thái | **Đã duyệt** (Huy, 10/12/2026: "Làm luôn cho ca 4 việc trên"); đã áp vào tài liệu, xem mục 5 |
| Người soạn | Claude, 09/12/2026 |
| ADR kèm | ADR-039 (hàng đợi trên bảng `jobs`, thay một phần ADR-028) |
| Phiếu | T-0073…T-0080 |

## 1. Lệch có chủ đích (đề xuất ghi vào tài liệu như mã đang làm)

| # | Tài liệu đã duyệt | Mã W2 | Lý do |
|---|---|---|---|
| 1 | ADR-028, DDD-08 MOD-WEB-19, 29, 33: pg-boss, `LISTEN/NOTIFY` | Hàng đợi trên bảng `jobs`, SSE đọc `events_outbox` mỗi 1 s, lịch dọn trong worker | ADR-039 |
| 2 | DDD-08 TBL-WEB-05: bản đầy đủ nén zstd ở kho đối tượng (`blob_ref`) | Bản đầy đủ lưu jsonb trong `game_versions.data`; bản vá lưu `patch`. Snapshot zstd theo nội dung chỉ dùng cho job | Đơn giản, đọc một truy vấn; ≤ 20 người |
| 3 | FR-WEB-31: gộp thay đổi trong 60 s thành một mốc | Mỗi lần lưu một mốc | Gộp cần khoá sửa (W3, cùng biên tập) |
| 4 | FR-WEB-18: bay tự do | Camera người chơi + góc chuẩn QA; bay tự do để W3 cùng chế độ biên tập MOD-RTM-16 | Cần điều khiển chuột/chạm trong player |
| 5 | FR-WEB-18, 20: đổi zone, tier, góc nạp tức thì | Đổi zone/tier/góc tải lại iframe; tua giờ và số đo gửi sống qua `SendMessage` | Player nạp zone/tier lúc khởi động |
| 6 | FR-WEB-19, EP-WEB perf-samples (JWT) | Link điện thoại `/m/<token>` (HMAC, 24 giờ); số đo gửi `POST /api/preview/<token>/perf` | Không cần đăng nhập trên điện thoại |
| 7 | DDD-08 §10: Caddy `forward_auth` phục vụ tệp gói | api phục vụ `/api/objects/builds/…`, `/engine/*`, `/m/*` (kiểm quyền hoặc token, `.br`/`.gz` khai `Content-Encoding`) | Một chỗ kiểm quyền |
| 8 | FR-WEB-40: loại `asset`, `publish`, `export`, `import` | Chưa có ở W2: job loại này kết thúc `fail_data` "chưa hỗ trợ" | W3 (asset), W4 (publish/export/import) |
| 9 | FR-WEB-62: đề xuất `ChoDuyet`/`HetHan` | Lịch sử chat + tiến độ giữ khi mở lại; đề xuất chưa có (bảng `proposals` ở W3) | Phụ thuộc W3 |
| 10 | FR-WEB-54: số link còn hạn, số bản xuất bản | Hiện 0 (chưa có `share_links`, `publications`); không có cảnh báo `link_open_long` | W4 |
| 11 | FR-DLG-25: báo cáo chi phí hội thoại NPC | Không áp dụng: ADR-035 bỏ hội thoại AI, NPC chỉ kịch bản tĩnh. Chi phí AI (Gemini/ElevenLabs) theo ngày/người/game/loại ở SCR-WEB-15 | Đề xuất bỏ FR-DLG-25 khỏi G-W2 (SRS-09, SRS-00 §4.3) |
| 12 | FR-WEB-06: hạn mức AI USD/ngày | Chỉ tính `usage_records` `self_paid=false` (Gemini, ElevenLabs), kiểm ở ai-gateway (cùng CR-13 §3) | Claude do người dùng tự trả |
| 13 | DDD-08 MOD-WEB-29 `doctor.ts`, mục 10 | Worker chạy `engine doctor --role worker --json`; exit 0/1 = sẵn sàng | Dùng lại CLI |
| 14 | UIUX: TanStack Router | Giữ router theo hash của W1 | Ít phụ thuộc; đổi được ở W4 |
| 15 | DDD-00 §9, CFG-WEB-04 | Thêm `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp` mọi phản hồi, `CORP same-origin` cho tệp gói và player; CSP riêng cho `/engine/*`, `/m/*` (`wasm-unsafe-eval`, inline script của mẫu player, `frame-ancestors 'self'`) | ADR-038 hệ quả |
| 16 | FR-WEB-44: giữ 30 bản CSDL, 8 bản đối tượng | `backup/pg-dump.sh` (`pg_dump -Fc`, xoá > 30 ngày), `backup/restic-objects.sh` (`--keep-last 8`, bỏ `private/cache`) | Đúng yêu cầu; nơi lưu khác máy chủ do Huy chọn (RESTIC_REPOSITORY) |
| 17 | DDD-08 TBL-WEB-13, 15 | `jobs`: thêm `priority`, `singleton_key`, `run_after`, `lease_until`, `cancel_requested`, bỏ `boss_id`; `events_outbox` thêm `type`. Các bảng W2 khác (`game_heads`, `upgrade_candidates`, `game_status_cache`, `ops_heartbeats`) đã có trong DDD-08 | Migration `web/api/drizzle/0001_w2_jobs.sql` |

## 2. Thay đổi tài liệu đề xuất khi duyệt

- ADR-028: ghi "một phần bị ADR-039 thay"; ADR README đã có dòng ADR-039 (Đề xuất).
- DDD-08: MOD-WEB-19, 29, 33 theo ADR-039; TBL-WEB-05 (mục 2), TBL-WEB-13, 15 (mục 17); PSC-WEB-03, 14, 15; §10 (mục 7, 13, 15).
- SRS-08: FR-WEB-31 (mục 3) chuyển phần gộp 60 s sang W3; FR-WEB-18 (mục 4) chuyển bay tự do sang W3; FR-WEB-40 ghi loại
  theo giai đoạn (mục 8); FR-WEB-19 (mục 6).
- SRS-09 + SRS-00 §4.3: bỏ FR-DLG-25 khỏi G-W2 (mục 11).
- TSD-00 sơ đồ mục 3 và trình tự job: "Hàng đợi (bảng jobs)" thay "pg-boss", "outbox" thay "NOTIFY".

## 3. Mục mở

- OIT-W2-01: ảnh `Dockerfile.worker` (Blender 5.2.4, KTX 4.4.2, ffmpeg 9.0, add-on) chưa dựng thử (Docker Hub 429 ở cloud).
- OIT-W2-02: player Unity cần chép vào kho đối tượng `public/engine/0.1.0/` trên máy chủ (bản build từ máy Huy).
- OIT-W2-03: đo xem trước trên điện thoại thật qua QR (A56) để có số fps/khung so ngân sách tier Vừa.
- OIT-W2-04: SSE chưa giới hạn số kết nối/người và chưa tự đóng khi tài khoản bị khoá (DDD-08 PSC-WEB-15 v1.2).

## 4. Tác động

Không đổi engine, schema game hay player ngoài phần thêm: `EditorBridgeReceiver` (Unity, `SetTimeOfDay`, `StatsStream`),
`BootOptions.zone`, mẫu WebGL nhận `zone` và `?perfpost=`. CLI thêm `@gamestudio/cli/lib` (xuất `planStaleFs`,
`packagerOutDir`…) cho api/worker dùng chung, không đổi lệnh.

## 5. Áp dụng (10/12/2026)

Huy duyệt CR-14 và ADR-039 ngày 10/12/2026. Đã sửa: ADR-028 (một phần bị ADR-039 thay), ADR-039 (Đã chốt), DDD-08 v1.2,
TSD-08 v1.5, TSD-00 v1.6, SRS-08 v1.4 (FR-WEB-19), SRS-07 v1.1 (FR-DLG-25 không áp dụng), SRS-00 v1.7 (§4.3 dòng W2).
Truy vết SRS, TSD, DDD chạy lại sạch.

Mục đã được giai đoạn sau làm, không cần sửa tài liệu: 3 (gộp 60 s, W3 CR-15 mục 2), 4 (bay tự do, W3), 8 phần `publish`,
`export`, `import` (W4 CR-16), 9 (đề xuất, W3), 10 (link và bản xuất bản, W4). Mục 8 phần `asset` còn mở theo CR-16 mục 18.
Mục 5, 12, 14, 16 không đổi tài liệu (mã khớp ý yêu cầu hoặc chỉ là cách làm).

