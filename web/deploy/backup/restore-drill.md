# Diễn tập khôi phục (FR-WEB-44; DDD-08 §10.3)

Làm mỗi quý trên máy thử, không đụng máy chủ thật. Ghi kết quả vào `docs/gates/` của cổng gần nhất.

1. Dựng stack trống: `docker compose --env-file .env.drill up -d db`.
2. Khôi phục CSDL: `pg_restore -d gamestudio --clean --if-exists <tệp .dump mới nhất>`.
3. Khôi phục đối tượng: `restic restore latest --tag gs-objects --target /srv/gs-objects-drill`.
4. Bật api + worker trỏ `GS_OBJECTS_DIR=/srv/gs-objects-drill`, đăng nhập, mở một game: lịch sử phiên bản
   đọc được (hash dữ liệu khớp), xem trước chạy (worker dựng lại cache nếu thiếu).
5. Đo RPO (tuổi bản sao lưu) ≤ 24 giờ, RTO (từ bước 1 tới bước 4) ≤ 4 giờ. Ghi số đo.

Cron gợi ý trên máy chủ (giờ máy chủ; CSDL hằng ngày giữ 30 bản, đối tượng Chủ nhật giữ 8 bản):

```
15 2 * * * cd /srv/gamestudio/web/deploy && docker compose exec -T worker sh web/deploy/backup/pg-dump.sh
45 2 * * 0 /srv/gamestudio/web/deploy/backup/restic-objects.sh
```

`compose.yaml` đã đặt `PGHOST/PGUSER/PGPASSWORD` cho worker và gắn `GS_BACKUP_HOST_DIR` (mặc định `./backup-data`) vào `/srv/gs-backup`.
