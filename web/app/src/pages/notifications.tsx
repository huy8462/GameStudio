// Chuông thông báo (FR-WEB-50; CMP thanh trên) và băng thông báo hệ thống đầu mọi trang (FR-WEB-58: đóng được, hiện lại khi
// nội dung đổi). Nội dung là văn bản thuần, hiển thị bằng text node. T-0080.
import { useEffect, useState } from 'react';

import type { AnnouncementView, NotificationView } from '@gamestudio/web-shared';

import { api } from '../api.js';
import { useEvents } from '../sse.js';

const KIND: Record<string, string> = {
  job_done: 'Job xong',
  job_failed: 'Job lỗi',
  shared: 'Được chia sẻ game',
  asset_review: 'Asset chờ duyệt',
  quota_warn: 'Sắp hết hạn mức',
  quota_block: 'Người dùng chạm hạn mức',
  admin_job: 'Quản trị đã xử lý job của bạn',
};

export function NotificationBell() {
  const [n, setN] = useState<{ unread: number; items: NotificationView[] }>({ unread: 0, items: [] });
  const [open, setOpen] = useState(false);
  const load = () => api<typeof n>('GET', '/api/notifications').then(setN, () => undefined);
  useEffect(() => void load(), []);
  useEvents(null, (e) => {
    if (e.type === 'notification') void load();
  });
  return (
    <span className="bell">
      <button className="ghost" aria-label={`Thông báo, ${n.unread} chưa đọc`} onClick={() => setOpen((o) => !o)}>
        🔔{n.unread > 0 ? ` ${n.unread}` : ''}
      </button>
      {open && (
        <div className="dropdown" role="menu">
          {n.items.length === 0 && <p className="muted">Chưa có thông báo.</p>}
          {n.items.map((x) => (
            <p key={x.id} className={x.read ? 'muted' : ''}>
              {KIND[x.kind] ?? x.kind}
              {x.count > 1 ? ` (${x.count})` : ''}
              {x.gameId ? (
                <>
                  {' · '}
                  <a href={`#/game/${encodeURIComponent(x.gameId)}/job`}>{x.gameId}</a>
                </>
              ) : null}
            </p>
          ))}
          <button className="ghost" onClick={() => void api('POST', '/api/notifications/read', {}).then(load)}>
            Đánh dấu đã đọc
          </button>
        </div>
      )}
    </span>
  );
}

const KEY = 'gs.announce.closed';

export function AnnouncementBar() {
  const [items, setItems] = useState<AnnouncementView[]>([]);
  const [closed, setClosed] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    api<{ items: AnnouncementView[] }>('GET', '/api/announcements').then(
      (r) => setItems(r.items),
      () => undefined,
    );
  }, []);
  // Khoá đóng = id + nội dung: sửa nội dung thì hiện lại.
  const keyOf = (a: AnnouncementView) => `${a.id}:${a.text}`;
  const shown = items.filter((a) => !closed.includes(keyOf(a)));
  const close = (a: AnnouncementView) => {
    const next = [...closed, keyOf(a)].slice(-50);
    setClosed(next);
    localStorage.setItem(KEY, JSON.stringify(next));
  };
  return (
    <>
      {shown.map((a) => (
        <div key={a.id} className={`announce ${a.level === 'CanhBao' ? 'warn' : ''}`} role="status">
          <span>{a.text}</span>
          <button className="ghost" aria-label="Đóng thông báo" onClick={() => close(a)}>
            ×
          </button>
        </div>
      ))}
    </>
  );
}
