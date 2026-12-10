// SCR-WEB-10 (người dùng, lời mời), SCR-WEB-12 (sử dụng), SCR-WEB-13 (cấu hình AI, chỉ "đã cấu hình / chưa") ở W1.
// FR-WEB-01, 03, 42, 43. Không có ô nhập khoá (FR-WEB-43).
import { useEffect, useState } from 'react';

import type { AiConfigView, InviteView, SysRole, UserView } from '@gamestudio/web-shared';

import { api } from '../api.js';
import { AdminModeration } from './admin-moderation.js';
import { AdminOps } from './admin-ops.js';

const ROLE: Record<SysRole, string> = { admin: 'Quản trị', creator: 'Người tạo game', viewer: 'Người xem' };

interface UsageRow {
  key: string;
  calls: number;
  inTokens: number;
  outTokens: number;
  costUsd: number;
  selfPaidUsd: number;
}

export function AdminPage({ meId }: { meId: string }) {
  const [users, setUsers] = useState<UserView[]>([]);
  const [invites, setInvites] = useState<InviteView[]>([]);
  const [usage, setUsage] = useState<UsageRow[]>([]);
  const [ai, setAi] = useState<AiConfigView[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<SysRole>('creator');
  const [msg, setMsg] = useState('');
  const [k, setK] = useState(0);
  useEffect(() => {
    void api<{ items: UserView[] }>('GET', '/api/admin/users').then((r) => setUsers(r.items));
    void api<{ items: InviteView[] }>('GET', '/api/admin/invites').then((r) => setInvites(r.items));
    void api<{ rows: UsageRow[] }>('GET', '/api/admin/usage?groupBy=service').then((r) => setUsage(r.rows));
    void api<{ ai: AiConfigView[] }>('GET', '/api/admin/config').then((r) => setAi(r.ai));
  }, [k]);
  const act = async (method: string, url: string, body?: unknown) => {
    try {
      await api(method, url, body);
      setMsg('');
      setK((x) => x + 1);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <section>
      <AdminOps />
      <AdminModeration />
      {msg && <p className="alert">{msg}</p>}
      <div className="card">
        <h2>Mời người dùng</h2>
        <div className="row">
          <input aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email@..." />
          <select aria-label="Vai trò" value={role} onChange={(e) => setRole(e.target.value as SysRole)}>
            {Object.entries(ROLE).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <button onClick={() => void act('POST', '/api/admin/invites', { email, role }).then(() => setEmail(''))}>
            Mời
          </button>
        </div>
        <table>
          <tbody>
            {invites
              .filter((i) => i.status === 'ChuaDung')
              .map((i) => (
                <tr key={i.id}>
                  <td>{i.email}</td>
                  <td>{ROLE[i.role]}</td>
                  <td>
                    <button className="ghost" onClick={() => void act('DELETE', `/api/admin/invites/${i.id}`)}>
                      Huỷ lời mời
                    </button>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <div className="card">
        <h2>Người dùng</h2>
        <table>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.email}</td>
                <td>
                  <select
                    aria-label="Vai trò"
                    value={u.role}
                    disabled={u.id === meId}
                    onChange={(e) => void act('PATCH', `/api/admin/users/${u.id}`, { role: e.target.value })}
                  >
                    {Object.entries(ROLE).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </td>
                <td>{u.status === 'BiKhoa' ? 'Bị khoá' : 'Hoạt động'}</td>
                <td>
                  {u.id !== meId && (
                    <button
                      className="ghost"
                      onClick={() =>
                        void act('PATCH', `/api/admin/users/${u.id}`, {
                          status: u.status === 'BiKhoa' ? 'HoatDong' : 'BiKhoa',
                        })
                      }
                    >
                      {u.status === 'BiKhoa' ? 'Mở khoá' : 'Khoá'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card">
        <h2>Sử dụng AI 30 ngày</h2>
        <p className="muted">
          Claude Code chạy trên máy và tài khoản của từng người dùng; chi phí đó do họ tự trả (cột "tự trả").
        </p>
        <table>
          <thead>
            <tr>
              <th>Dịch vụ</th>
              <th>Lượt</th>
              <th>Token vào/ra</th>
              <th>USD</th>
              <th>Tự trả</th>
            </tr>
          </thead>
          <tbody>
            {usage.map((r) => (
              <tr key={r.key}>
                <td>{r.key}</td>
                <td>{r.calls}</td>
                <td>
                  {r.inTokens.toLocaleString('vi-VN')} / {r.outTokens.toLocaleString('vi-VN')}
                </td>
                <td>{r.costUsd.toFixed(2)}</td>
                <td>{r.selfPaidUsd.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card">
        <h2>Dịch vụ AI của máy chủ</h2>
        <table>
          <tbody>
            {ai.map((a) => (
              <tr key={a.task}>
                <td>{a.task}</td>
                <td>{a.provider}</td>
                <td>{a.model}</td>
                <td>{a.configured ? 'Đã cấu hình' : 'Chưa cấu hình'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
