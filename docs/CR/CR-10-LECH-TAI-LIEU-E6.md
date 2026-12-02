# CR-10: Gom lệch tài liệu phát sinh ở E6 (T-0053…T-0060)

| Mục | Nội dung |
|---|---|
| Mã | CR-10 |
| Yêu cầu | Huy: làm trọn từng giai đoạn, duyệt một lần cuối giai đoạn |
| Trạng thái | **Đã duyệt và đã áp** (Huy duyệt 02/12/2026) |
| Người soạn | Claude, 01/12/2026 |
| ADR kèm | Không (giao diện HTML là thay đổi thiết kế mức module, không đổi công nghệ đã chốt) |

## 1. Lý do

E6 làm điều kiện G-E5 (đỉnh draw call), tương tác, biến game, lưu, giao diện, hội thoại tĩnh, NPC, hành vi động vật, âm thanh hiệu ứng, bot playtest. Mã đi khác tài liệu ở các chỗ dưới. **[Mã]** sửa tài liệu theo mã; **[Hoãn]** phần chưa làm.

## 2. Thay đổi đề xuất

### DDD-02 (thế giới)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| MOD-WLD-15, PSC-WLD-10, 11 | **[Mã]** impostor gộp sẵn theo (lớp, loài, góc phần tư) `World/Vegetation/ImpostorBatch.cs`, shader Impostor nhánh TEXCOORD1; cỏ gộp theo mảnh 16 m (4 × 4 ô), dựng tối đa 2 mảnh/khung; lý do: GLES/WebGL chia lô RenderMeshInstanced ~128 instance (A56) | T-0053 |

### DDD-03 (asset, âm thanh)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| PSC-AST-11, CFG-AST-05 | **[Mã]** clip sfx < 2 s dung sai ±1,5 LU; clip chạm trần −1,5 dBTP chấp nhận khi nhỏ hơn đích (bước audio v3) | T-0059 |
| DTO-AST-05 / manifest | **[Mã]** `manifest.audio.sfx` (id → M4A) | T-0059 |
| FR-AST-23, 25 | **[Hoãn]** âm thật ElevenLabs/CC0 và nhạc nền: khi có game mẫu | T-0059 |

### DDD-04 (runtime, QA)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| MOD-RTM-10 | **[Mã]** HUD, menu tạm dừng, cài đặt, credit, khung thoại vẽ bằng HTML trên trang (`WebGLTemplates/GameStudio/gs-hud.js`), cầu `gs:ui` + `UiCommand`, `Interaction/UiBridgeSystem.cs`; không dùng UI Toolkit | T-0055, T-0056 |
| MOD-RTM-09, 14, PSC-RTM-05, 06 | **[Mã]** `Interaction/{GameState,InteractionSystem}.cs`; tên biến game chữ thường + gạch dưới (lexer biểu thức); vật phẩm là `item.<id>`; điểm tương tác duyệt thẳng danh sách (chưa lưới 8 m) | T-0054 |
| SCH (mới) | **[Mã]** schema `interaction/1` (`data/entities/interactions/*.json`): position hoặc attachTo, radiusM, condition, once, action, effects | T-0054 |
| MOD-RTM-12, DTO-RTM-06, PSC-RTM-07 | **[Mã]** `Interaction/SaveSystem.cs` + `gs-save.jslib`; bản lưu theo tên biến, thêm `tod`, `done`; lưu 60 s và sau tương tác; tắt ở ?nosave, ?view, ?perf, mode test/preview; **[Hoãn]** lưu khi mất tiêu điểm | T-0054 |
| DTO-RTM-01 | **[Mã]** `runtime` thêm `state`, `interactions`, `language`, `credits`, `dialogues`, `dialogueItems`; packager v12 | T-0054…56 |
| MOD-QA-03 | **[Mã]** bot chạy trong player (`Perf/BotSystem.cs`, ?bot=, bước 1/20 s, camera tắt), `engine qa --bot` (`engine/qa/src/bot.ts`, `cli/commands/qa-bot.ts`), báo cáo qa-bot/1; **[Hoãn]** kịch bản `qa/bot/*.json` (dùng --goals) | T-0060 |
| MOD-RTM-13 | **[Mã]** perf ghi `peak` (tư thế camera ở khung đỉnh draw call); navmesh tách khung > 100 ms lúc chơi | T-0053 |
| MOD-CHR-10, PSC-CHR-07 | **[Mã]** sửa lỗi từ T-0019: mỗi lát dựng NavMesh chỉ truyền nguồn và bao của lát nên lát sau xoá lát trước (cả zone còn 64 đỉnh, tìm đường luôn hỏng); nay bao = hợp các lát đã dựng + lát mới (Unity giữ ô không đổi). `NavService` coi id họ tác nhân âm là "không có" (id tạo lúc chạy có thể âm) nên mọi truy vấn đường hỏng; nay dùng `NavMeshZoneBuilder.NoAgent` | T-0060 |

### DDD-05 (nhân vật, NPC, động vật)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| SCH-CHR-02 | **[Mã]** schema `npc/1` (nhà, lịch trình idle/wander/goto/patrol/follow, hội thoại, quay nhìn); NPC đi cùng bước `animals` (`npcs[]`) | T-0057 |
| MOD-CHR-05…10 | **[Mã]** `NpcAi/Agents/{Agent,AnimalBrain,NpcBrain}.cs`; lịch trình thay máy trạng thái khai báo; quay nhìn bằng thân; **[Hoãn]** mẫu đám đông FR-CHR-14, graph hành vi đầy đủ | T-0057 |
| SCH-CHR-03 | **[Mã]** animal/1 thêm `temperament`, `herd`; bước animals xuất `sounds`, `minDepth` | T-0058, T-0059 |
| MOD-CHR-08 | **[Mã]** đàn theo con đầu, gà tán loạn rồi tụ lại, chim boids, cá ràng buộc mask, LOD hành vi 30/80 m (mỗi khung/8 Hz/2 Hz); **[Hoãn]** world.spawns[] (FR-CHR-35), điểm đậu perch, hạt chim xa, nhận chủ FR-CHR-29 | T-0058 |

### DDD-07 (hội thoại)

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| DTO-DLG-01, SCH-DLG-01 | **[Mã]** schema `dialogue/1`; hành động `{op, target, value}` (như effects), `do` ở nút | T-0056 |
| MOD-DLG-08, 09, EP-DLG-05 | **[Mã]** kiểm đặt trong `engine/build/steps/dialogue-check/src/check.ts`; đầu vào tệp `data/dialogue/*.json` + `/game.json/state` | T-0056 |
| MOD-DLG-03, 04 | **[Mã]** khung thoại HTML; câu bâng quơ hiện ở dòng thông báo HUD | T-0056, T-0057 |

### SRS-05

| Chỗ | Thay đổi | Phiếu |
|---|---|---|
| FR-CHR-11 | **[Mã]** loại bề mặt bước chân suy từ nước + độ dốc; **[Hoãn]** tra ảnh surface | T-0059 |

## 3. Ảnh hưởng

- Bước mới `dialogue.check`; bước `animals` v2, `audio` v3, `packager` v12.
- Game cũ không có dữ liệu mới vẫn build được (danh sách rỗng).

## 4. Đã áp

Huy duyệt 02/12/2026 ("duyệt G-E6 có điều kiện kèm CR-10"). Tài liệu đã sửa, mỗi tài liệu có dòng lịch sử "CR-10 (Huy duyệt 02/12/2026)": DDD-02 1.6, DDD-03 1.5, DDD-04 1.8, DDD-05 1.5, DDD-07 1.2, SRS-05 1.3. Truy vết SRS, TSD, DDD, UIUX sạch.
