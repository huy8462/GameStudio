// Quản trị W2 (SCR-WEB-15 tổng quan, 13 hệ thống + job, 16 kiểm toán, 17 danh sách game, 11 hạn mức, 18 thông báo hệ thống;
// FR-WEB-06, 48, 51…54, 58; UIUX-04). T-0080.
import { useEffect, useState } from 'react';

import type { AnnouncementView, JobView } from '@gamestudio/web-shared';

import { api } from '../api.js';
import { JobCard } from './jobs-panel.js';

type Tab = 'tong-quan' | 'job' | 'game' | 'han-muc' | 'kiem-toan' | 'thong-bao';
const TABS: [Tab, string][] = [
  ['tong-quan', 'Tổng quan'],
  ['job', 'Job'],
  ['game', 'Game'],
  ['han-muc', 'Hạn mức'],
  ['kiem-toan', 'Kiểm toán'],
  ['thong-bao', 'Thông báo hệ thống'],
];
const ALERT: Record<string, string> = {
  worker_down: 'Worker không đạt doctor hoặc mất nhịp',
  job_fail_env: 'Job lỗi môi trường trong 24 giờ',
  quota_high: 'Người dùng ≥ 80% hạn mức AI',
  backup_late: 'Sao lưu quá hạn',
  storage_high: 'Kho đối tượng > 80%',
};

interface Overview {
  kpi: {
    activeUsers7d: number;
    jobs24h: Record<string, number>;
    aiUsdToday: number;
    aiUsd7d: number;
    storagePct: number | null;
    apiP95Ms: number | null;
  };
  alerts: { kind: string; severity: string; params: Record<string, unknown> }[];
}

function OverviewTab() {
  const [o, setO] = useState<Overview | null>(null);
  const [sys, setSys] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    void api<Overview>('GET', '/api/admin/overview').then(setO);
    void api<Record<string, unknown>>('GET', '/api/admin/system').then(setSys);
  }, []);
  if (!o) return <p className="muted">Đang tải…</p>;
  const k = o.kpi;
  return (
    <div>
      <div className="grid kpi">
        <div className="card">
          Người dùng hoạt động 7 ngày: <b>{k.activeUsers7d}</b>
        </div>
        <div className="card">
          Job 24 giờ: <b>{k.jobs24h['ok'] ?? 0}</b> xong · {k.jobs24h['fail'] ?? 0} lỗi · {k.jobs24h['running'] ?? 0}{' '}
          chạy · {k.jobs24h['waiting'] ?? 0} chờ
        </div>
        <div className="card">
          Chi phí AI (máy chủ): hôm nay ${k.aiUsdToday.toFixed(2)} · 7 ngày ${k.aiUsd7d.toFixed(2)}
        </div>
        <div className="card">
          Dung lượng: {k.storagePct === null ? 'chưa cấu hình' : `${Math.round(k.storagePct * 100)}%`}
        </div>
        <div className="card">API P95: {k.apiP95Ms === null ? '—' : `${k.apiP95Ms} ms`}</div>
      </div>
      <h3>Cảnh báo cần xử lý</h3>
      {o.alerts.length === 0 && <p className="muted">Không có cảnh báo.</p>}
      <ul>
        {o.alerts.map((a, i) => (
          <li key={i} className={a.severity === 'error' ? 'alert' : a.severity === 'warn' ? 'warn' : ''}>
            {ALERT[a.kind] ?? a.kind}: {JSON.stringify(a.params)}
          </li>
        ))}
      </ul>
      {sys && (
        <details>
          <summary>Hệ thống (worker, job, sao lưu)</summary>
          <pre className="report">{JSON.stringify(sys, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}

function JobsTab() {
  const [items, setItems] = useState<(JobView & { gameName: string | null; requestedByName: string | null })[]>([]);
  const [status, setStatus] = useState('');
  const [msg, setMsg] = useState('');
  const load = () =>
    api<{ items: typeof items }>('GET', `/api/admin/jobs${status ? `?status=${status}` : ''}`).then((r) =>
      setItems(r.items),
    );
  useEffect(() => void load(), [status]);
  const act = async (id: string, what: 'cancel' | 'retry') => {
    const reason = prompt(what === 'cancel' ? 'Lý do huỷ' : 'Lý do thử lại');
    if (!reason) return;
    try {
      await api('POST', `/api/admin/jobs/${id}/${what}`, { reason });
      setMsg('');
      void load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <div>
      <select aria-label="Lọc trạng thái" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">Mọi trạng thái</option>
        {['Cho', 'DangChay', 'Xong', 'Loi', 'DaHuy'].map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      {msg && <p className="alert">{msg}</p>}
      {items.map((j) => (
        <div key={j.id}>
          <p className="muted">
            {j.gameName ?? j.gameId} · {j.requestedByName ?? j.requestedBy}
          </p>
          <JobCard j={j} onCancel={() => void act(j.id, 'cancel')} />
          {(j.status === 'Loi' || j.status === 'DaHuy') && (
            <button className="ghost" onClick={() => void act(j.id, 'retry')}>
              Thử lại
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function GamesTab() {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<
    { id: string; name: string; ownerName: string | null; status: string; bytes: number; updatedAt: string }[]
  >([]);
  const load = () =>
    api<{ items: typeof items }>('GET', `/api/admin/games?q=${encodeURIComponent(q)}`).then((r) => setItems(r.items));
  useEffect(() => void load(), []);
  return (
    <div>
      <div className="row">
        <input aria-label="Tìm game" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tên game" />
        <button className="ghost" onClick={() => void load()}>
          Tìm
        </button>
      </div>
      <table>
        <thead>
          <tr>
            <th>Game</th>
            <th>Chủ</th>
            <th>Trạng thái</th>
            <th>Dung lượng</th>
            <th>Sửa cuối</th>
          </tr>
        </thead>
        <tbody>
          {items.map((g) => (
            <tr key={g.id}>
              <td>
                <a href={`#/game/${encodeURIComponent(g.id)}`}>{g.name}</a> <span className="muted">(chỉ đọc)</span>
              </td>
              <td>{g.ownerName}</td>
              <td>{g.status}</td>
              <td>{(g.bytes / 1024 ** 2).toFixed(1)} MB</td>
              <td>{new Date(g.updatedAt).toLocaleString('vi-VN')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function QuotaTab() {
  const [items, setItems] = useState<
    { userId: string; aiUsdPerDay: number; concurrentJobs: number; storageGb: number; maxGames: number }[]
  >([]);
  const [msg, setMsg] = useState('');
  const load = () => api<{ items: typeof items }>('GET', '/api/admin/quotas').then((r) => setItems(r.items));
  useEffect(() => void load(), []);
  const save = async (row: (typeof items)[number]) => {
    try {
      await api('PUT', '/api/admin/quotas', { users: [row] });
      setMsg('Đã lưu, có hiệu lực ngay.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const set = (i: number, k: string, v: string) =>
    setItems((o) => o.map((r, j) => (j === i ? { ...r, [k]: Number(v) } : r)));
  return (
    <div>
      {msg && <p className="muted">{msg}</p>}
      <table>
        <thead>
          <tr>
            <th>Người dùng</th>
            <th>AI USD/ngày</th>
            <th>Job đồng thời</th>
            <th>GB</th>
            <th>Số game</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {items.map((r, i) => (
            <tr key={r.userId}>
              <td>{r.userId === '*' ? 'Mặc định' : r.userId}</td>
              {(['aiUsdPerDay', 'concurrentJobs', 'storageGb', 'maxGames'] as const).map((k) => (
                <td key={k}>
                  <input
                    aria-label={k}
                    type="number"
                    min={0}
                    value={r[k]}
                    onChange={(e) => set(i, k, e.target.value)}
                  />
                </td>
              ))}
              <td>
                <button className="ghost" onClick={() => void save(r)}>
                  Lưu
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AuditTab() {
  const [f, setF] = useState({ from: '', to: '', action: '', object: '' });
  const [items, setItems] = useState<
    { id: number; at: string; userId: string | null; action: string; objectType: string; objectId: string }[]
  >([]);
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const load = () => api<{ items: typeof items }>('GET', `/api/admin/audit?${qs}`).then((r) => setItems(r.items));
  useEffect(() => void load(), []);
  return (
    <div>
      <div className="row wrap">
        <input aria-label="Từ ngày" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        <input aria-label="Đến ngày" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
        <input
          aria-label="Hành động"
          placeholder="Hành động"
          value={f.action}
          onChange={(e) => setF({ ...f, action: e.target.value })}
        />
        <input
          aria-label="Đối tượng"
          placeholder="Id đối tượng"
          value={f.object}
          onChange={(e) => setF({ ...f, object: e.target.value })}
        />
        <button className="ghost" onClick={() => void load()}>
          Lọc
        </button>
        <a className="btn ghost" href={`/api/admin/audit?${qs}${qs ? '&' : ''}format=csv`}>
          Xuất CSV
        </a>
      </div>
      <table>
        <tbody>
          {items.map((r) => (
            <tr key={r.id}>
              <td>{new Date(r.at).toLocaleString('vi-VN')}</td>
              <td>{r.userId}</td>
              <td>{r.action}</td>
              <td>
                {r.objectType}:{r.objectId}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AnnounceTab() {
  const [items, setItems] = useState<AnnouncementView[]>([]);
  const [a, setA] = useState({ text: '', level: 'ThongTin', showFrom: '', showUntil: '' });
  const [msg, setMsg] = useState('');
  const load = () =>
    api<{ items: AnnouncementView[] }>('GET', '/api/admin/announcements').then((r) => setItems(r.items));
  useEffect(() => void load(), []);
  const create = async () => {
    try {
      await api('POST', '/api/admin/announcements', {
        ...a,
        showFrom: new Date(a.showFrom).toISOString(),
        showUntil: new Date(a.showUntil).toISOString(),
      });
      setMsg('');
      void load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <div>
      <div className="row wrap">
        <input
          aria-label="Nội dung"
          maxLength={200}
          placeholder="Nội dung (≤ 200 ký tự)"
          value={a.text}
          onChange={(e) => setA({ ...a, text: e.target.value })}
        />
        <select aria-label="Mức" value={a.level} onChange={(e) => setA({ ...a, level: e.target.value })}>
          <option value="ThongTin">Thông tin</option>
          <option value="CanhBao">Cảnh báo</option>
        </select>
        <input
          aria-label="Hiện từ"
          type="datetime-local"
          value={a.showFrom}
          onChange={(e) => setA({ ...a, showFrom: e.target.value })}
        />
        <input
          aria-label="Hiện đến"
          type="datetime-local"
          value={a.showUntil}
          onChange={(e) => setA({ ...a, showUntil: e.target.value })}
        />
        <button onClick={() => void create()}>Đăng</button>
      </div>
      {msg && <p className="alert">{msg}</p>}
      <ul>
        {items.map((x) => (
          <li key={x.id}>
            [{x.level === 'CanhBao' ? 'Cảnh báo' : 'Thông tin'}] {x.text}{' '}
            <span className="muted">
              {new Date(x.showFrom).toLocaleString('vi-VN')} → {new Date(x.showUntil).toLocaleString('vi-VN')}
            </span>{' '}
            <button className="ghost" onClick={() => void api('DELETE', `/api/admin/announcements/${x.id}`).then(load)}>
              Gỡ
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AdminOps() {
  const [tab, setTab] = useState<Tab>('tong-quan');
  return (
    <div className="card">
      <div className="tabs" role="tablist">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'on' : ''}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'tong-quan' && <OverviewTab />}
      {tab === 'job' && <JobsTab />}
      {tab === 'game' && <GamesTab />}
      {tab === 'han-muc' && <QuotaTab />}
      {tab === 'kiem-toan' && <AuditTab />}
      {tab === 'thong-bao' && <AnnounceTab />}
    </div>
  );
}
