// SCR-WEB-03 Tài khoản của tôi (OIU-WEB-04 GET /api/me/usage; FR-WEB-06, 07): sử dụng hôm nay so hạn mức, cảnh báo ≥ 80%.
// CR-13: chi phí Claude Code do người dùng tự trả qua tài khoản Claude của họ, chỉ thống kê. T-0080.
import { useEffect, useState } from 'react';

import type { MyUsage } from '@gamestudio/web-shared';

import { api } from '../api.js';

const usd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 });
const gb = (b: number) => `${(b / 1024 ** 3).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} GB`;

function Meter({
  label,
  used,
  limit,
  text,
  warn,
}: {
  label: string;
  used: number;
  limit: number;
  text: string;
  warn: boolean;
}) {
  return (
    <div className="meter">
      <div className="row between">
        <span>{label}</span>
        <span className={warn ? 'warn' : 'muted'}>{text}</span>
      </div>
      <progress max={Math.max(limit, 1e-9)} value={Math.min(used, limit)} aria-label={label} />
    </div>
  );
}

export function AccountPage() {
  const [u, setU] = useState<MyUsage | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => void api<MyUsage>('GET', '/api/me/usage').then(setU, (e: Error) => setMsg(e.message)), []);
  if (!u) return <p className="muted pad">{msg || 'Đang tải…'}</p>;
  const w = (k: MyUsage['warn'][number]) => u.warn.includes(k);
  return (
    <section className="card">
      <h2>Tài khoản của tôi</h2>
      {u.warn.length > 0 && (
        <p className="alert">Bạn đã dùng từ 80% hạn mức ở một số mục. Liên hệ quản trị nếu cần nâng.</p>
      )}
      <Meter
        label="Chi phí AI hôm nay (ảnh, âm thanh)"
        used={u.ai.usedUsd}
        limit={u.ai.limitUsd}
        warn={w('ai')}
        text={`${usd.format(u.ai.usedUsd)} / ${usd.format(u.ai.limitUsd)}`}
      />
      <p className="muted">
        Claude Code tự trả qua tài khoản Claude của bạn hôm nay: {usd.format(u.ai.selfPaidUsd)} (không tính hạn mức).
      </p>
      <Meter
        label="Job đang chờ/chạy"
        used={u.jobs.active}
        limit={u.jobs.limit}
        warn={w('jobs')}
        text={`${u.jobs.active} / ${u.jobs.limit}`}
      />
      <Meter
        label="Dung lượng"
        used={u.storage.bytes}
        limit={u.storage.limitBytes}
        warn={w('storage')}
        text={`${gb(u.storage.bytes)} / ${gb(u.storage.limitBytes)}`}
      />
      <Meter
        label="Số game"
        used={u.games.count}
        limit={u.games.limit}
        warn={w('games')}
        text={`${u.games.count} / ${u.games.limit}`}
      />
    </section>
  );
}
