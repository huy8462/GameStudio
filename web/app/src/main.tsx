// Điểm vào SPA (MOD-WEB-20). Bộ định tuyến hash tối giản (giữ ở W2, CR-14: TanStack Router khi có editor W3).
// W2: chuông thông báo (FR-WEB-50), băng thông báo hệ thống (FR-WEB-58), Tài khoản của tôi (SCR-WEB-03).
import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import type { Me } from '@gamestudio/web-shared';

import { api } from './api.js';
import { AccountPage } from './pages/account.js';
import { AdminPage } from './pages/admin.js';
import { AnnouncementBar, NotificationBell } from './pages/notifications.js';
import { BridgePanel } from './pages/bridge-panel.js';
import { CreatePage } from './pages/create.js';
import { ImportPage } from './pages/import-page.js';
import { LibraryPage } from './pages/library.js';
import { LoginPage } from './pages/login.js';
import './styles.css';

// W3: không gian làm việc (editor + bộ kiểm schema) tải riêng để trang thư viện nhẹ.
const GamePage = lazy(() => import('./pages/game.js').then((m) => ({ default: m.GamePage })));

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
  const next = sessionStorage.getItem('gs_next');
  if (next && /^\/p\/[A-Za-z0-9_-]{22}$/.test(next)) {
    sessionStorage.removeItem('gs_next');
    location.href = next;
  }

  const [, page = '', arg = '', sub = ''] = hash.split('/');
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
        <NotificationBell />
        <a href="#/tai-khoan" className="muted">
          {me.name || me.email}
        </a>
        <button className="ghost" onClick={() => void logout()}>
          Đăng xuất
        </button>
      </header>
      <AnnouncementBar />
      <main>
        {page === '' && <LibraryPage me={me} />}
        {page === 'tao' && <CreatePage sessionId={arg || undefined} />}
        {page === 'game' && (
          <Suspense fallback={<p className="muted">Đang tải…</p>}>
            <GamePage gameId={decodeURIComponent(arg)} tab={sub} />
          </Suspense>
        )}
        {page === 'nhap' && <ImportPage />}
        {page === 'tai-khoan' && <AccountPage />}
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
