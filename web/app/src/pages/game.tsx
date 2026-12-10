// SCR-WEB-05: chat của game (FR-WEB-10: lịch sử, cuộn thêm, tìm; FR-WEB-11 qua cầu nối, CR-13) + panel phải W2 (T-0080):
// Tiến độ (SCR-WEB-19, mở sẵn khi "Làm tiếp"), Job (FR-WEB-14), Phiên bản (SCR-WEB-08), Xem trước (FR-WEB-16…20).
// Mở lại game: tin đầu là tóm tắt tiến độ (FR-INT-34, FR-WEB-62). Văn bản AI hiển thị bằng text node (FR-WEB-46).
import { useEffect, useState } from 'react';

import type { ChatMessage, ChatReply, Page } from '@gamestudio/web-shared';

import { api } from '../api.js';
import { runOnBridge } from '../bridge.js';
import { PreviewPanel } from '../preview/preview-panel.js';
import { BridgeBadge } from './bridge-panel.js';
import { JobsPanel } from './jobs-panel.js';
import { ProgressPanel } from './progress-panel.js';
import { VersionsPanel } from './versions-panel.js';

const TABS = [
  ['tien-do', 'Tiến độ'],
  ['xem-truoc', 'Xem trước'],
  ['job', 'Job'],
  ['phien-ban', 'Phiên bản'],
] as const;
type Tab = (typeof TABS)[number][0];

interface GameInfo {
  id: string;
  name: string;
  currentVersion: number;
  myPerm: string | null;
}

export function GamePage({ gameId, tab: initial }: { gameId: string; tab?: string }) {
  const [tab, setTab] = useState<Tab>(TABS.find(([t]) => t === initial)?.[0] ?? 'tien-do');
  const [summary, setSummary] = useState<string[]>([]);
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

  const canEdit = g?.myPerm === 'chu' || g?.myPerm === 'sua';
  return (
    <div className="workspace">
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
        {summary.length > 0 && (
          <div className="msg system summary" aria-label="Tóm tắt tiến độ">
            {summary.map((l, i) => (
              <p key={i}>{l}</p>
            ))}
          </div>
        )}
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
      <aside className="card side">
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
        {tab === 'tien-do' && <ProgressPanel gameId={gameId} canBuild={canEdit} onSummary={setSummary} />}
        {tab === 'xem-truoc' && <PreviewPanel gameId={gameId} />}
        {tab === 'job' && <JobsPanel gameId={gameId} />}
        {tab === 'phien-ban' && <VersionsPanel gameId={gameId} canEdit={canEdit} />}
      </aside>
    </div>
  );
}
