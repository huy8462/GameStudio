# Biên bản rà soát bảo mật trước G-W4 (NFR-WEB-09, NFR-GEN-07; T-0095)

Ngày 10/12/2026, Claude (cloud). Phạm vi: `web/**` (api, worker, ai-gateway, bridge, app), nhánh W1→W4. Kết luận: **không
còn lỗi mức cao** trong mã chạy trên máy chủ; còn 6 cảnh báo mức vừa/thấp ở công cụ dev; 3 điểm đã sửa trong W4.

## 1. Quét

| Công cụ | Kết quả |
|---|---|
| `pnpm audit --prod` | 0 lỗ hổng |
| `pnpm audit` (cả dev) | Trước: 1 nghiêm trọng + 2 cao (`cross-spawn` qua eslint). Vá bằng `overrides` → còn 5 vừa + 1 thấp: `minimatch`, `glob` (eslint, công cụ gốc), `esbuild` (drizzle-kit, chỉ sinh migration). Không có trong ảnh máy chủ |
| gitleaks 8.30.1 `detect --no-git` cả repo | không phát hiện |
| gitleaks `git main..HEAD` (14 commit W1–W3; mã W4 nằm trong lượt quét thư mục ở trên) | không phát hiện |

## 2. OWASP Top 10 (2021)

| Mục | Kiểm | Kết quả |
|---|---|---|
| A01 Kiểm soát truy cập | Mỗi route khai `config.action`, khởi động lỗi nếu thiếu (PSC-WEB-02); quyền theo game ở mỗi yêu cầu; không lộ game của người khác (404). W4: xuất bản/link chỉ chủ (test 403 với Sửa), quản trị `admin.moderation`, Ngừng dùng/xoá asset chỉ chủ game sở hữu hoặc quản trị, `importToken` gắn người tải | Đạt (test permissions, w4-*) |
| A02 Mật mã | Token link 128 bit `randomBytes`, chỉ lưu sha256, hiện một lần; token xem trước HMAC-SHA256 + `timingSafeEqual`; cookie phiên `HttpOnly`, `Secure` ngoài localhost | Đạt |
| A03 Injection | Drizzle tham số hoá; worker SQL `$n`; lệnh engine là mảng argv cố định, zone/tier kiểm regex (PSC-WEB-03); không chuỗi shell | Đạt |
| A04 Thiết kế | Bản xuất bản bất biến; link hết hạn/thu hồi → 410; asset thiếu provenance chặn xuất bản; nhập gói kiểm trước khi ghi | Đạt |
| A05 Cấu hình | Header `nosniff`, `referrer-policy`, `no-store`, COOP/COEP; giới hạn thân 1 MB (phần tải lên 8 MB) | Đạt |
| A06 Thành phần lỗi thời | Xem mục 1 | Đạt (còn mức vừa ở dev) |
| A07 Xác thực | Google OIDC PKCE + state + nonce; đăng nhập thử chỉ khi `publicOrigin` localhost; phiên có hạn | Đạt |
| A08 Toàn vẹn | Gói nhập: chặn zip-slip, symlink, mã hoá, zip64, trùng tên, > 20.000 tệp, > 2 GB, kiểm CRC (engine `readZip`); sha256 theo `manifest-goi.json` | Đạt |
| A09 Ghi log | Kiểm toán: publish, link_create/revoke(_admin), link.retarget, publication_takedown, owner_transfer, asset_deprecate/delete, game_import(_into); log không ghi cookie/khoá/nội dung chat | Đạt |
| A10 SSRF | W4 không thêm lời gọi ra ngoài (nhập asset bằng URL chưa làm, CR-16 mục 18) | Không áp dụng |
| CSRF | Mọi phương thức ghi cần `Origin` đúng (cả PUT phần tải lên) | Đạt |
| XSS | React tự thoát chuỗi (credit, tên asset, lý do); trang 410 tĩnh | Đạt sau sửa S1 |

## 3. Điểm đã sửa trong W4

| # | Mô tả | Mức | Sửa |
|---|---|---|---|
| S1 | `/play/<id>/*` cùng nguồn với Studio: tệp HTML/JS trong bản xuất bản có thể chạy với cookie phiên | Cao (tiềm ẩn) | Chặn `.html/.js/.mjs/.css/.svg/.xml` (cả `.br/.gz`) ở `/play`; test 404 |
| S2 | Ghép phần tải lên trong bộ nhớ (≤ 2 GB/lượt): nhiều lượt dở cùng lúc gây cạn RAM | Vừa | Tối đa 3 lượt tải dở mỗi người (429); test |
| S3 | Tên tệp asset trong gói có ký tự lạ → khoá kho sai (lỗi 500) | Thấp | Làm sạch từng đoạn `[A-Za-z0-9._-]` |
| S4 | RateLimiter: đồng hồ lùi làm âm số token (khoá người dùng rất lâu) | Thấp | Bỏ phần thời gian âm |

## 4. Rủi ro chấp nhận (đề xuất)

- `/play/<publicId>/` đọc được không cần link khi biết `publicId` (ULID 80 bit ngẫu nhiên); thu hồi link không chặn URL đã lộ,
  gỡ bản thì chặn (DDD-08 PSC-WEB-18 như thiết kế).
- `GET /api/users/lookup` cho biết một email có tài khoản (chỉ người đã đăng nhập, khớp tuyệt đối, giới hạn tần suất đọc).
- Tệp tải lên dở không có lịch dọn (`private/tmp/uploads`): thêm vào việc dọn của worker ở W sau.
- Chưa chạy quét động (ZAP) trên poc: gom vào việc Huy (m4 G-W4).
