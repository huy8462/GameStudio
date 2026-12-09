// Ghép đôi cầu nối Claude Code (CR-13 IF-WEB-07; ADR-035: báo rõ khi chưa cài cầu nối hoặc chưa đăng nhập Claude Code).
import { useEffect, useState } from 'react';

import type { BridgeStatus } from '@gamestudio/web-shared';

import { bridgeStatus, forget, pair, saved } from '../bridge.js';

export function useBridge(): { status: BridgeStatus | null; error: string; refresh: () => void } {
  const [status, setStatus] = useState<BridgeStatus | null>(null);
  const [error, setError] = useState('');
  const [k, setK] = useState(0);
  useEffect(() => {
    bridgeStatus().then(
      (s) => {
        setStatus(s);
        setError('');
      },
      (e: Error) => {
        setStatus(null);
        setError(e.message);
      },
    );
  }, [k]);
  return { status, error, refresh: () => setK((x) => x + 1) };
}

export function BridgeBadge() {
  const { status, error } = useBridge();
  if (status?.paired && status.claude.installed) return <span className="ok">Cầu nối sẵn sàng</span>;
  return (
    <a className="warn" href="#/cau-noi">
      {error || (!status?.claude.installed ? 'Chưa cài Claude Code' : 'Chưa ghép đôi cầu nối')}
    </a>
  );
}

export function BridgePanel() {
  const { status, error, refresh } = useBridge();
  const [code, setCode] = useState('');
  const [port, setPort] = useState(String(saved().port));
  const [msg, setMsg] = useState('');
  const doPair = async () => {
    try {
      await pair(code, Number(port));
      setMsg('Đã ghép đôi.');
      refresh();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <section className="card">
      <h2>Cầu nối Claude Code</h2>
      <p className="muted">
        Web Studio soạn game bằng Claude Code chạy trên máy của bạn, với tài khoản Claude của chính bạn. Máy chủ không
        thấy thông tin đăng nhập của bạn.
      </p>
      <ol>
        <li>Cài Claude Code và chạy lệnh claude một lần để đăng nhập.</li>
        <li>
          Chạy cầu nối: <code>gs-bridge --origin {location.origin}</code>
        </li>
        <li>Nhập mã ghép đôi 8 ký tự hiện trong cửa sổ cầu nối.</li>
      </ol>
      <p aria-live="polite">
        Trạng thái:{' '}
        {error ? (
          <span className="warn">{error}</span>
        ) : status ? (
          <span>
            cầu nối v{status.version}, Claude Code{' '}
            {status.claude.installed ? `có (${status.claude.version ?? '?'})` : 'chưa cài'},{' '}
            {status.paired ? 'đã ghép đôi' : 'chưa ghép đôi'}
          </span>
        ) : (
          'đang kiểm…'
        )}
      </p>
      <div className="row">
        <input
          aria-label="Mã ghép đôi"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Mã ghép đôi"
          maxLength={8}
        />
        <input aria-label="Cổng" value={port} onChange={(e) => setPort(e.target.value)} size={6} />
        <button onClick={() => void doPair()}>Ghép đôi</button>
        <button className="ghost" onClick={() => (forget(), refresh())}>
          Bỏ ghép đôi
        </button>
        <button className="ghost" onClick={refresh}>
          Kiểm lại
        </button>
      </div>
      {msg && <p>{msg}</p>}
    </section>
  );
}
