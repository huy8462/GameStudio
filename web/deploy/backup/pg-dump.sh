#!/bin/sh
# Sao lưu PostgreSQL hằng ngày (FR-WEB-44; DDD-08 §10.3). Chạy bằng cron máy chủ:
#   docker compose exec -T db sh /backup/pg-dump.sh   hoặc trên máy chủ với PGHOST/PGUSER/PGPASSWORD đặt sẵn.
# Ghi nhịp vào ops_heartbeats(key='backup.db') để trang quản trị cảnh báo khi > 26 giờ không có bản sao lưu.
# Không in mật khẩu; đường dẫn đích lấy từ GS_BACKUP_DIR.
set -eu
DIR="${GS_BACKUP_DIR:-/srv/gs-backup/db}"
KEEP="${GS_BACKUP_KEEP_DAYS:-30}"
DB="${PGDATABASE:-gamestudio}"
mkdir -p "$DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$DIR/$DB-$STAMP.dump"
beat() {
  psql -v ON_ERROR_STOP=1 -q -d "$DB" -c "INSERT INTO ops_heartbeats(key, at, ok, note) VALUES ('backup.db', now(), $1, '$2')
    ON CONFLICT (key) DO UPDATE SET at = excluded.at, ok = excluded.ok, note = excluded.note" || true
}
if pg_dump -Fc -d "$DB" -f "$OUT.part"; then
  mv "$OUT.part" "$OUT"
  SIZE="$(wc -c < "$OUT" | tr -d ' ')"
  find "$DIR" -name "$DB-*.dump" -mtime +"$KEEP" -delete
  beat true "bytes=$SIZE"
  echo "{\"level\":\"info\",\"msg\":\"backup.db\",\"bytes\":$SIZE}"
else
  rm -f "$OUT.part"
  beat false "pg_dump_failed"
  echo '{"level":"error","msg":"backup.db.failed"}'
  exit 1
fi
