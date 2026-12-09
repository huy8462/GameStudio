// Điểm vào SPA (MOD-WEB-20). Bộ định tuyến hash tối giản ở W1 (TanStack Router từ W2, CR-13 mục 4).
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import type { Me } from '@gamestudio/web-shared';

import { api } from './api.js';
import { AdminPage } from './pages/admin.js';
import { BridgePanel } from './pages/bridge-panel.js';
import { CreatePage } from './pages/create.js';
import { GamePage } from './pages/game.js';
import { LibraryPage } from './pages/library.js';
import { LoginPage } from './pages/login.js';
import './styles.css';

function useHash(): string {
  const [h, setH] = useState(location.hash || '#/');
  useEffect(() => {
    const on = () => setH(location.hash || '#/');
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return h;
}

function App() {
  const hash = useHash();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(() => {
    if (hash.startsWith('#/login')) return;
    api<Me>('GET', '/api/me').then(setMe, () => setMe(null));
  }, [hash]);

  if (hash.startsWith('#/login') || me === null) return <LoginPage />;
  if (me === undefined) return <p className="muted pad">Đang tải…</p>;

  const [, page = '', arg = ''] = hash.split('/');
  const logout = async () => {
    await api('POST', '/api/auth/logout').catch(() => undefined);
    location.hash = '#/login';
  };
  return (
    <div className="shell">
      <header className="top">
        <a href="#/" className="brand">
          GameStudio
        </a>
        <nav>
          <a href="#/">Thư viện</a>
          {me.role !== 'viewer' && <a href="#/tao">Tạo game</a>}
          <a href="#/cau-noi">Cầu nối Claude Code</a>
          {me.role === 'admin' && <a href="#/quan-tri">Quản trị</a>}
        </nav>
        <span className="muted">{me.name || me.email}</span>
        <button className="ghost" onClick={() => void logout()}>
          Đăng xuất
        </button>
      </header>
      <main>
        {page === '' && <LibraryPage me={me} />}
        {page === 'tao' && <CreatePage sessionId={arg || undefined} />}
        {page === 'game' && <GamePage gameId={decodeURIComponent(arg)} />}
        {page === 'cau-noi' && <BridgePanel />}
        {page === 'quan-tri' && me.role === 'admin' && <AdminPage meId={me.id} />}
      </main>
    </div>
  );
}

const root = document.getElementById('root');
if (root)
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
