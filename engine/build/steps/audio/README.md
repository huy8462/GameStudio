# @gamestudio/step-audio

Bước build `audio` (T-0031; MOD-AST-13, PSC-AST-11, DTO-AST-05, ADR-037; PSC-CLI-02 bước 1). Bước node toàn game, không dep. Gọi `@gamestudio/audio` (`processAudio`). Cần `ffmpeg`, `ffprobe`; **cần `pnpm -r build` trước `engine build`.**

## Vào

- `assets/audio/<id>.{wav,flac,ogg,mp3}` của game; `id` theo `^[a-z0-9][a-z0-9_-]*$`, không trùng giữa các đuôi.
- Tuỳ chọn `assets/audio/<id>.json`: `{kind?: sfx|ambience|music|voice, loop?, loopPoints?: {startS, endS} /*trong nguồn*/, tags?, surface?}`.
- `world.json/ambience[]`: `{zoneId | regionId, todIds[], ref, volume 0..1}`; `ref` là id (chấp nhận cả `audio/<id>`, `assets/audio/<id>.wav`).
- Mặc định: id được `ambience` dùng → `kind: ambience`, lặp; còn lại `sfx` không lặp; `music` cũng lặp.

## Ra

- `audio/<id>.m4a` (AAC-LC, −16 LUFS), `audio/<id>.audio.json` (sidecar `audio/1`, có `loopPoints` khi lặp).
- `audio.json` (`audio-index/1`, ngoài DTO): `clips[] {id, kind, loop, loopPoints?, durationS, file, sidecar}`, `ambience[]` đã chuẩn hoá. Packager đọc để đóng gói và ghi `manifest.audio`.
- Không có tệp nguồn: chỉ mục rỗng, bước đạt. Kiểm của `processAudio` (codec, lufs, duration, seam) thành `checks` `<id>.<kiểm>`; một kiểm trượt → `fail`.

## Lỗi

Dữ liệu sai (ambience sai dạng, trỏ id không có nguồn, cấu hình hỏng): thoát 4. Thiếu ffmpeg: 5. ffmpeg lỗi: 6.

## Mã

`src/plan.ts` (thuần: `planAudio`, `normalizeAmbience`, `refId`), `src/index.ts` (`run(ctx)`). Test: `src/audio-step.test.ts`.
