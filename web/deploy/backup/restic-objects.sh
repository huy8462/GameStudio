#!/bin/sh
# Sao lưu kho đối tượng (/srv/gs-objects) bằng restic (FR-WEB-44; DDD-08 §10.3). Cron máy chủ, mỗi ngày sau pg-dump.sh.
# Cần RESTIC_REPOSITORY và RESTIC_PASSWORD_FILE (đặt ngoài repo). Giữ 7 ngày, 4 tuần, 6 tháng.
# Ghi nhịp vào ops_heartbeats(key='backup.objects'); psql dùng PGHOST/PGUSER/PGPASSWORD/PGDATABASE của môi trường.
set -eu
SRC="${GS_OBJECTS_DIR:-/srv/gs-objects}"
beat() {
  psql -v ON_ERROR_STOP=1 -q -c "INSERT INTO ops_heartbeats(key, at, ok, note) VALUES ('backup.objects', now(), $1, '$2')
    ON CONFLICT (key) DO UPDATE SET at = excluded.at, ok = excluded.ok, note = excluded.note" || true
}
# Bỏ thư mục cache build (dựng lại được) để bản sao lưu gọn.
if restic backup --quiet --tag gs-objects --exclude "$SRC/private/cache" "$SRC" \
  && restic forget --quiet --tag gs-objects --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune; then
  beat true "ok"
  echo '{"level":"info","msg":"backup.objects"}'
else
  beat false "restic_failed"
  echo '{"level":"error","msg":"backup.objects.failed"}'
  exit 1
fi
