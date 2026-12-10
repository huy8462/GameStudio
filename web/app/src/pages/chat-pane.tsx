// Chat của game (SCR-WEB-05 cột trái; FR-WEB-10, 11 qua cầu nối CR-13; W3: thẻ đề xuất SCR-INT-01 trong luồng chat
// FR-WEB-12, câu hỏi trả lời từ dữ liệu FR-WEB-13, tin "có asset chờ duyệt" mở SCR-AST-01 FR-WEB-15). Văn bản AI hiển thị
// bằng text node (FR-WEB-46). T-0085 (tách từ game.tsx W2).
import { useEffect, useState } from 'react';

import type { ChatMessage, ChatReply, Page } from '@gamestudio/web-shared';

import { api } from '../api.js';
import { runOnBridge } from '../bridge.js';
import { ProposalCard } from '../editor/proposal-card.js';
import { useEvents } from '../sse.js';

export function ChatPane({
  gameId,
  summary,
  onOpenAssets,
}: {
  gameId: string;
  summary: string[];
  onOpenAssets(): void;
}) {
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
  useEffect(() => void load(undefined, ''), [gameId]);
  useEvents(gameId, (e) => (e.type === 'asset.pending' || e.type === 'proposal.created') && void load(undefined, ''));

  const send = async (t = text) => {
    setBusy(true);
    setMsg('');
    try {
      const r = await api<ChatReply>('POST', `${base}/chat`, { text: t });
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
    <section className="card chat">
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
        {[...items].reverse().map((m) =>
          m.kind === 'proposal' && m.refId ? (
            <ProposalCard key={m.id} id={m.refId} onRetry={(req) => void send(req)} />
          ) : (
            <p key={m.id} className={`msg ${m.kind}`}>
              {m.body}
              {m.refId === 'asset-review' && (
                <button className="link" onClick={onOpenAssets}>
                  {' '}
                  Mở
                </button>
              )}
            </p>
          ),
        )}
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
          placeholder="Hỏi hoặc nhờ sửa game, vd. “thêm 5 con gà ở sân”…"
        />
        <button disabled={busy || !text.trim()} onClick={() => void send()}>
          {busy ? 'Đang trả lời…' : 'Gửi'}
        </button>
      </div>
    </section>
  );
}
