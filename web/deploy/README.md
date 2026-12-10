# web/deploy

Triển khai Web Studio (MOD-WEB-31, MOD-WEB-21): `compose.yaml` (db PostgreSQL 17, api, worker, ai-gateway, caddy, app-dist),
`Caddyfile` (HSTS, CSP, COOP/COEP cho player đa luồng ADR-038), `Dockerfile.node`, `Dockerfile.worker` (Blender, KTX, ffmpeg, uv; FR-WEB-45), `backup/` (FR-WEB-44).
Chép `.env.example` thành `.env` trên máy chủ, điền bí mật ở đó (không commit).

```
docker compose --env-file .env up -d --build
```

Máy chủ poc đã có Caddy chính giữ TLS: đặt `GS_SITE=:8443` và cho Caddy chính `reverse_proxy` tới cổng này
(Caddy chính phải giữ nguyên header COOP/COEP và không đệm SSE).

W2:

- Biến mới trong `.env`: `GS_PREVIEW_SECRET` (≥ 32 ký tự, ký link xem trước điện thoại), `GS_ENGINE_VERSION` (mặc định 0.1.0).
- Player Unity: chép bản build WebGL vào volume `objects` ở `public/engine/<GS_ENGINE_VERSION>/` (api phục vụ `/engine/*`).
- Sao lưu: `backup/pg-dump.sh` (CSDL, chạy trong container worker), `backup/restic-objects.sh` (kho đối tượng); diễn tập
  khôi phục theo `backup/restore-drill.md`. Trang quản trị cảnh báo khi quá 26 giờ (CSDL) hoặc 8 ngày (đối tượng) không có nhịp sao lưu tốt.
