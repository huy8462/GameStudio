// SCR-WEB-02 Thư viện game (FR-WEB-08, FR-WEB-09; WF-WEB-02): lọc của tôi/được chia sẻ/lưu trữ/thùng rác; đổi tên,
// lưu trữ, nhân bản, xoá, khôi phục; phiên tạo game đang dở. Nút chỉ ẩn theo quyền, máy chủ vẫn kiểm (FR-WEB-05).
import { useEffect, useState } from 'react';

import { can, type GameSummary, type Me, type Page } from '@gamestudio/web-shared';

import { api } from '../api.js';

const TABS = [
  ['mine', 'Của tôi'],
  ['shared', 'Được chia sẻ'],
  ['archived', 'Lưu trữ'],
  ['trash', 'Thùng rác'],
] as const;

interface OpenIntake {
  sessionId: string;
  status: string;
  description: string;
}

export function LibraryPage({ me }: { me: Me }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('mine');
  const [games, setGames] = useState<GameSummary[]>([]);
  const [open, setOpen] = useState<OpenIntake[]>([]);
  const [msg, setMsg] = useState('');
  const [k, setK] = useState(0);
  useEffect(() => {
    api<Page<GameSummary>>('GET', `/api/games?filter=${tab}`).then(
      (p) => setGames(p.items),
      (e: Error) => setMsg(e.message),
    );
    api<{ items: OpenIntake[] }>('GET', '/api/me/intake').then(
      (p) => setOpen(p.items),
      () => setOpen([]),
    );
  }, [tab, k]);

  const act = async (method: string, url: string, body?: unknown) => {
    try {
      await api(method, url, body);
      setMsg('');
      setK((x) => x + 1);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const rename = (g: GameSummary) => {
    const name = prompt('Tên mới', g.name);
    if (name) void act('PATCH', `/api/games/${g.id}`, { name });
  };

  return (
    <section>
      <div className="row between">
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
        {can(me.role, null, 'game.create') && (
          <a className="btn" href="#/tao">
            Tạo game
          </a>
        )}
      </div>
      {msg && <p className="alert">{msg}</p>}
      {tab === 'mine' && open.length > 0 && (
        <div className="card">
          <h3>Đang tạo dở</h3>
          {open.map((o) => (
            <p key={o.sessionId}>
              <a href={`#/tao/${o.sessionId}`}>{o.description}</a> <span className="muted">({o.status})</span>
            </p>
          ))}
        </div>
      )}
      {games.length === 0 && <p className="muted">Chưa có game nào ở mục này.</p>}
      <div className="grid">
        {games.map((g) => {
          const ok = (a: Parameters<typeof can>[2]) => can(me.role, g.myPerm, a, g.status);
          return (
            <article key={g.id} className="card game">
              <h3>
                <a href={`#/game/${encodeURIComponent(g.id)}`}>{g.name}</a>
              </h3>
              <p className="muted">
                Phiên bản {g.currentVersion} ·{' '}
                {new Date(g.updatedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
              </p>
              <div className="row">
                {ok('game.archive') && g.status !== 'DaXoa' && (
                  <button className="ghost" onClick={() => rename(g)}>
                    Đổi tên
                  </button>
                )}
                {ok('game.archive') && g.status === 'DangLam' && (
                  <button
                    className="ghost"
                    onClick={() => void act('PATCH', `/api/games/${g.id}`, { status: 'LuuTru' })}
                  >
                    Lưu trữ
                  </button>
                )}
                {ok('game.archive') && g.status === 'LuuTru' && (
                  <button
                    className="ghost"
                    onClick={() => void act('PATCH', `/api/games/${g.id}`, { status: 'DangLam' })}
                  >
                    Bỏ lưu trữ
                  </button>
                )}
                {ok('game.duplicate') && g.status !== 'DaXoa' && (
                  <button className="ghost" onClick={() => void act('POST', `/api/games/${g.id}/duplicate`, {})}>
                    Nhân bản
                  </button>
                )}
                {ok('game.delete') && g.status !== 'DaXoa' && (
                  <button
                    className="ghost danger"
                    onClick={() =>
                      confirm(`Chuyển "${g.name}" vào thùng rác 30 ngày?`) && void act('DELETE', `/api/games/${g.id}`)
                    }
                  >
                    Xoá
                  </button>
                )}
                {g.status === 'DaXoa' && g.myPerm === 'chu' && (
                  <button className="ghost" onClick={() => void act('POST', `/api/games/${g.id}/restore`, {})}>
                    Khôi phục
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
