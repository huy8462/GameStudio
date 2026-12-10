// SCR-WEB-01 Đăng nhập (FR-WEB-02, AC-08-01: email chưa mời → thông báo có hướng dẫn). Đăng nhập thử chỉ ở localhost.
import { useState } from 'react';

import { ERRORS, type ErrorCode } from '@gamestudio/web-shared';

import { api } from '../api.js';

export function LoginPage() {
  const err = new URLSearchParams(location.search).get('err') as ErrorCode | null;
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  // W4 (FR-WEB-36 requireLogin): quay lại link chơi thử sau khi đăng nhập (chỉ đường dẫn /p/<token>).
  const next = new URLSearchParams(location.search).get('next');
  if (next && /^\/p\/[A-Za-z0-9_-]{22}$/.test(next)) sessionStorage.setItem('gs_next', next);
  const dev = async () => {
    try {
      await api('POST', '/api/auth/dev', { email });
      location.href = '/';
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <div className="center">
      <div className="card narrow">
        <h1>GameStudio</h1>
        <p className="muted">Tạo game 3D từ mô tả. Chỉ dành cho người được mời.</p>
        {err && err in ERRORS && (
          <p className="alert" role="alert">
            {ERRORS[err].messageVi}
          </p>
        )}
        <a className="btn" href="/api/auth/google/start">
          Đăng nhập bằng Google
        </a>
        {local && (
          <details>
            <summary className="muted">Đăng nhập thử (studio-test)</summary>
            <input aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email" />
            <button onClick={() => void dev()}>Vào</button>
            {msg && <p className="alert">{msg}</p>}
          </details>
        )}
      </div>
    </div>
  );
}
