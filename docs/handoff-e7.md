# Bàn giao E7 (09/12/2026: xong phần Claude, G-E7 chờ Huy)

Đọc kèm: `docs/gates/G-E7.md`, `docs/CR/CR-11-LECH-TAI-LIEU-E7.md` (chờ duyệt), phiếu `docs/tickets/T-0061…T-0064.md`.

## Trạng thái repo

- Nhánh `claude/project-thread-tah1oi` chứa toàn bộ E7 (`main` cục bộ cũng có vài commit E7 đầu). **Chưa push**, một PR cho cả E7 (Huy dặn 03/12).
- Game mẫu: `games/lu-khach-khoi-vuong` (brief Huy duyệt 08/12). Thư mục `.intake/` (mô tả gốc) không commit.
- Bản đo A56: `engine/unity/Build/stage-e7` (`pkg/` game thử E6, `pkg-khoi/` game mẫu), chưa chép lên poc.
- Lệnh kiểm trong thư mục game: `engine qa --bot --duration 600 --seed 1 --repeat 2 --player engine/unity/Build/player`, `engine qa --visual --player …`.

## Phiếu

| Phiếu | Nội dung | Trạng thái |
|---|---|---|
| T-0061 | Điều kiện G-E6: LOD0 cây theo tier, lát NavMesh, bot hết kẹt, ảnh QA ổn định, perf-gon/1 | xong, chờ số A56 |
| T-0062 | Đếm vật liệu, bộ nhớ theo tier | xong, chờ số 4 tier A56 |
| T-0063 | Đám đông xa instancing | xong |
| T-0064 | Game mẫu một zone + engine: visibleIf, san_dem/nightChase, họ khoi, terraceM, lodKeep; sửa lỗi đồ bố trí co nhỏ (E4), bóng nướng lật z (E5) | xong |

## Việc còn lại

- Bot game mẫu: 1/3 cặp chạy lệch 3 m (NavMesh đồ bố trí theo thời gian thực?). NavMesh chưa cập nhật khi vật visibleIf hiện ra.
- Phần sandbox hoãn (CR-11): thế giới vô tận, phá/đặt khối, chiến đấu, hầm ngục, trùm.
- Huy: push + PR E7, cho chép stage-e7 lên poc, đo A56 4 tier, chơi thử, duyệt G-E7 và CR-11.
