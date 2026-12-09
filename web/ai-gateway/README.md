# @gamestudio/web-ai-gateway

Cổng AI nội bộ (MOD-WEB-26…28). Chỉ nơi giữ khoá Gemini/ElevenLabs (biến môi trường); không có Claude (ADR-035).

- `GET /internal/configured` → `{gemini, elevenlabs}` có/không khoá.
- `POST /internal/image`, `POST /internal/audio`: token dịch vụ (`GS_GATEWAY_TOKEN_*`), giới hạn theo `ai_config.rpm`
  (`rate_buckets`), ghi `usage_records`. Bảng do `web/api` tạo (migration chung).
