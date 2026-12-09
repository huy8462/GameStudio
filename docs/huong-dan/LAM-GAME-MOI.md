# Làm một game mới bằng dữ liệu (engine E0–E8)

T-0066 (E8; BO-01, BR-06…09, FR-INT-01, FR-CLI-07, FR-QA-08). Hướng dẫn cho người và Claude Code: dựng game mới **chỉ bằng
dữ liệu + asset**, không sửa mã engine. Ví dụ đầy đủ: `games/lu-khach-khoi-vuong` (game mẫu E7). Web Studio (W1–W4) sẽ gọi
đúng các lệnh này; tới lúc đó dùng CLI.

## 1. Từ mô tả tới brief

1. `pnpm engine new-game --from mo-ta.md [--image ref.jpg]`: phân tích, hỏi tối đa 5 câu/vòng. Thoát 3 + `HANDOFF_PENDING` khi cần mô hình trả lời:
   dùng skill `engine-intake` (đọc `req-<n>.json`, viết `res-<n>.json`) rồi chạy lại lệnh.
2. Người dùng đọc brief của phiên rồi tự chạy `--resume <sessionId> --confirm` (ghi `games/<id>/`). Claude không tự xác nhận (QĐ-11).
3. Kết quả: `games/<id>/data/{game,world,palette,budgets}.json` từ `games/_template/data`.

## 2. Tệp dữ liệu

| Tệp | Nội dung chính | Schema |
|---|---|---|
| `data/game.json` | id, seed, camera, `features` (combat, hunting, dialogueMode `static`), `state` (cờ, bộ đếm, nhiệm vụ) | `game/1` |
| `data/world.json` | địa hình thủ tục (`procedural`, `erosion.terraceM`), `zones`, nước, thực vật, `placementRules`, `placedObjects`, `timeOfDay`/`dayNightCycle`, `spawns` | `world/1` |
| `data/palette.json`, `budgets.json` | bảng màu phong cách; ngân sách tier (giữ mặc định A56 trừ khi có lý do) | `palette/1`, `budgets/1` |
| `data/entities/interactions/*.json` | điểm tương tác: `position`, `radiusM`, `action`, `condition`, `effects` | `interaction/1` |
| `data/entities/animals/*.json` | loài: `family`, `spawn`, `behavior`, `temperament` (vd `san_dem` + `nightChase`) | `animal/1` |
| `data/entities/npc/*.json`, hội thoại | NPC lịch trình, cây thoại tĩnh (ADR-035) | `npc/1`, `dialogue/1` |
| `recipes/*.json` | công thức asset bằng code (họ `khoi`, cây, đá, công trình…) | `asset/1` |

Biểu thức điều kiện (`condition`, `visibleIf`, `safe[].if`, `respawnIf`) dùng ngôn ngữ an toàn ADR-022:
`flag.x`, `item.go >= 6`, `counter.mau > 0`, `quest.q1.state == 'done'`, `&&`, `||`, `!`.

## 3. Mẫu hay dùng (chép từ game mẫu)

- **Chế tạo nhiều bước:** chuỗi interaction có `condition` trên cờ trước, `effects` `take_item` + `set_flag`
  (`lam-riu` → `lam-cuoc` → `ren-cuoc-dong`).
- **Công trình hiện dần:** `placedObjects[].visibleIf: "flag.tuong"`. Va chạm và NavMesh theo cờ (T-0065): thú, sinh vật đêm
  đi vòng công trình vừa dựng.
- **Nguy hiểm ban đêm:** loài `temperament: "san_dem"` + `nightChase.safe[]` (vùng an toàn có điều kiện, vd nơi trú đã lợp mái).
- **Thu thập lặp lại:** interaction `give_item` với nhiều điểm (`chat-go-1..3`).

## 4. Build, kiểm, xuất bản

```
pnpm engine validate --all                       # schema mọi tệp data
pnpm engine build --game games/<id> --json       # tăng dần theo hash (ADR-023); --stale --dry-run để xem trước
pnpm engine status --game games/<id> --json
pnpm engine qa --visual --game games/<id> --player engine/unity/Build/player
pnpm engine qa --bot --duration 600 --seed 1 --repeat 2 --game games/<id> --player engine/unity/Build/player
pnpm engine publish --game games/<id> --json     # gói cho player chung (ADR-036)
```

Đạt khi: validate thoát 0; bot hai lần cùng seed cùng `distanceM`, 0 kẹt, 0 rơi; ảnh QA khớp baseline; ngân sách tier Vừa
(tam giác ≤ 650k, draw call, `coreZoneMB` ≤ 8) trong báo cáo perf. Đo A56: skill `engine-unity-perf`.

## 5. Khi nào phải sửa engine

Chỉ khi dữ liệu không diễn đạt được (vd E7 thêm `visibleIf`, `san_dem`, họ `khoi`). Khi đó: phiếu riêng, ghi lệch tài liệu vào
CR, cập nhật mục 3 của tệp này. Tỉ lệ thay đổi dữ liệu/asset so với mã là chỉ số BO-01 (≥ 80% dữ liệu).
