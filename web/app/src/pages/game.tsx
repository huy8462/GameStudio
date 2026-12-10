// SCR-WEB-05 rút gọn ở W1: chat của game (FR-WEB-10: lịch sử, cuộn thêm, tìm; FR-WEB-11 qua cầu nối, CR-13).
// Editor, xem trước và build làm ở W2–W3. Văn bản AI hiển thị bằng text node (FR-WEB-46).
import { useEffect, useState } from 'react';

import type { ChatMessage, ChatReply, Page } from '@gamestudio/web-shared';

import { api } from '../api.js';
import { runOnBridge } from '../bridge.js';
import { BridgeBadge } from './bridge-panel.js';

interface GameInfo {
  id: string;
  name: string;
  currentVersion: number;
  myPerm: string | null;
}

export function GamePage({ gameId }: { gameId: string }) {
  const [g, setG] = useState<GameInfo | null>(null);
  const [items, setItems] = useState<ChatMessage[]>([]);
  const [next, setNext] = useState<string | undefined>();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const base = `/api/games/${encodeURIComponent(gameId)}`;

  const load = async (before?: string, search = q) => {
    const qs = new URLSearchParams({ ...(before ? { before } : {}), ...(search ? { q: search } : {}) });
    const p = await api<Page<ChatMessage>>('GET', `${base}/chat?${qs.toString()}`);
    setItems((old) => (before ? [...old, ...p.items] : p.items));
    setNext(p.next);
  };
  useEffect(() => {
    api<GameInfo>('GET', base).then(setG, (e: Error) => setMsg(e.message));
    void load(undefined, '');
  }, [gameId]);

  const send = async () => {
    setBusy(true);
    setMsg('');
    try {
      const r = await api<ChatReply>('POST', `${base}/chat`, { text });
      setText('');
      if (r.pending && r.relayId) {
        const res = await runOnBridge(r.pending);
        await api<ChatReply>('POST', `${base}/chat/${r.relayId}/relay`, res);
      }
      await load(undefined, '');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <div className="row between">
        <h2>{g?.name ?? gameId}</h2>
        <span className="muted">Phiên bản {g?.currentVersion ?? '…'}</span>
        <BridgeBadge />
      </div>
      <div className="row">
        <input
          aria-label="Tìm trong lịch sử"
          placeholder="Tìm trong lịch sử"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button className="ghost" onClick={() => void load(undefined, q)}>
          Tìm
        </button>
      </div>
      <div className="chat-log">
        {[...items].reverse().map((m) => (
          <p key={m.id} className={`msg ${m.kind}`}>
            {m.body}
          </p>
        ))}
        {next && (
          <button className="ghost" onClick={() => void load(next)}>
            Xem tin cũ hơn
          </button>
        )}
      </div>
      {msg && <p className="alert">{msg}</p>}
      <div className="row">
        <textarea
          aria-label="Tin nhắn"
          rows={2}
          maxLength={4000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Hỏi về game của bạn…"
        />
        <button disabled={busy || !text.trim()} onClick={() => void send()}>
          {busy ? 'Đang trả lời…' : 'Gửi'}
        </button>
      </div>
    </section>
  );
}
