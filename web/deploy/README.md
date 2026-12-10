# web/deploy

Triển khai W1 (MOD-WEB-31): `compose.yaml` (db PostgreSQL 17, api, ai-gateway, caddy, app-dist), `Caddyfile` (HSTS, CSP),
`Dockerfile.node`. Chép `.env.example` thành `.env` trên máy chủ, điền bí mật ở đó (không commit).

```
docker compose --env-file .env up -d --build
```

Máy chủ poc đã có Caddy chính giữ TLS: đặt `GS_SITE=:8443` và cho Caddy chính `reverse_proxy` tới cổng này.
