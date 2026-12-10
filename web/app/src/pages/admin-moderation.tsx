// Kiểm duyệt và kho asset cho Quản trị (SCR-WEB-17 phần W4; FR-WEB-55, 57, 59; EP-WEB-48, 49): thu hồi link, gỡ bản
// xuất bản (lý do ≥ 10 ký tự, chủ game nhận thông báo), chuyển chủ game, asset thiếu provenance / Ngừng dùng. T-0090…T-0093.
import { useEffect, useState } from 'react';

import type { LinkView } from '@gamestudio/web-shared';

import { api, type ApiFailure } from '../api.js';

type AdminLink = LinkView & { gameId: string; gameName: string };
interface AdminAsset {
  ref: string;
  ownerGameName: string;
  name: string;
  license: string;
  status: string;
  usedBy: number;
  provenanceOk: boolean;
}

export function AdminModeration() {
  const [links, setLinks] = useState<AdminLink[]>([]);
  const [assets, setAssets] = useState<AdminAsset[]>([]);
  const [filter, setFilter] = useState<'missing' | 'NgungDung' | ''>('missing');
  const [reason, setReason] = useState('');
  const [tr, setTr] = useState({ gameId: '', email: '', keep: true });
  const [msg, setMsg] = useState('');
  const fail = (e: unknown) => setMsg((e as ApiFailure).message);
  const load = () => {
    api<{ items: AdminLink[] }>('GET', '/api/admin/links?open=1').then((r) => setLinks(r.items), fail);
    const q = filter === 'missing' ? 'missing=1' : filter ? `status=${filter}` : '';
    api<{ items: AdminAsset[] }>('GET', `/api/admin/assets?${q}`).then((r) => setAssets(r.items), fail);
  };
  useEffect(load, [filter]);
  const act = (p: Promise<unknown>) => p.then(() => (setMsg('Đã xử lý.'), load()), fail);
  const transfer = async () => {
    const u = await api<{ id: string }>('GET', `/api/users/lookup?email=${encodeURIComponent(tr.email)}`).catch(
      () => null,
    );
    if (!u) return setMsg('Không thấy người dùng.');
    await act(
      api('POST', `/api/admin/games/${encodeURIComponent(tr.gameId)}/transfer`, {
        newOwnerId: u.id,
        oldOwnerPerm: tr.keep ? 'sua' : null,
        reason,
      }),
    );
  };
  return (
    <div className="card stack">
      <h2>Kiểm duyệt</h2>
      {msg && <p className="muted">{msg}</p>}
      <label className="field">
        <span>Lý do (≥ 10 ký tự, gửi cho chủ game)</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <h3>Link chơi thử đang mở</h3>
      <ul>
        {links.map((l) => (
          <li key={l.id} className="row between">
            <span>
              {l.gameName} · bản {l.publicationN} · …{l.tokenHint} · {l.requireLogin ? 'cần đăng nhập' : 'công khai'} ·
              hết hạn {l.expiresAt ? new Date(l.expiresAt).toLocaleDateString('vi-VN') : 'không hạn'}
            </span>
            <span className="row">
              <button
                className="ghost"
                disabled={reason.trim().length < 10}
                onClick={() => void act(api('DELETE', `/api/admin/links/${l.id}`, { reason }))}
              >
                Thu hồi link
              </button>
              <button
                className="ghost"
                disabled={reason.trim().length < 10}
                onClick={() => void act(api('POST', `/api/admin/publications/${l.publicationId}/takedown`, { reason }))}
              >
                Gỡ bản xuất bản
              </button>
            </span>
          </li>
        ))}
      </ul>
      <h3>Chuyển chủ game</h3>
      <div className="row wrap">
        <input placeholder="id game" value={tr.gameId} onChange={(e) => setTr({ ...tr, gameId: e.target.value })} />
        <input placeholder="email chủ mới" value={tr.email} onChange={(e) => setTr({ ...tr, email: e.target.value })} />
        <label>
          <input type="checkbox" checked={tr.keep} onChange={(e) => setTr({ ...tr, keep: e.target.checked })} /> Chủ cũ
          giữ quyền Sửa
        </label>
        <button disabled={!tr.gameId || !tr.email || reason.trim().length < 10} onClick={() => void transfer()}>
          Chuyển
        </button>
      </div>
      <h3>Kho asset</h3>
      <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
        <option value="missing">Thiếu provenance</option>
        <option value="NgungDung">Ngừng dùng</option>
        <option value="">Tất cả</option>
      </select>
      <ul>
        {assets.map((a) => (
          <li key={`${a.ownerGameName}/${a.ref}`}>
            {a.name} <code>{a.ref}</code> · {a.ownerGameName} · {a.license || 'thiếu license'} · {a.status} · {a.usedBy}{' '}
            game khác dùng
          </li>
        ))}
      </ul>
    </div>
  );
}
