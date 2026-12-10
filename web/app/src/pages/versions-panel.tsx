// SCR-WEB-08 Phiên bản (FR-WEB-31…33; AC-08-08; WF-WEB-08): dòng thời gian, khác biệt theo đối tượng, khôi phục (tạo mốc
// mới), đặt tên/gắn sao. T-0080.
import { useEffect, useState } from 'react';

import type { ObjectDiff, Page, VersionView } from '@gamestudio/web-shared';

import { api } from '../api.js';
import { useEvents } from '../sse.js';

const SRC: Record<string, string> = {
  chat: 'chat',
  editor: 'editor',
  json: 'JSON',
  restore: 'khôi phục',
  import: 'nhập',
  upgrade: 'nâng cấp',
};
const KIND: Record<string, string> = { add: 'thêm', remove: 'xoá', change: 'đổi' };
const fmt = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });

export function VersionsPanel({ gameId, canEdit }: { gameId: string; canEdit: boolean }) {
  const [items, setItems] = useState<VersionView[]>([]);
  const [next, setNext] = useState<string | undefined>();
  const [sel, setSel] = useState<number[]>([]);
  const [diff, setDiff] = useState<ObjectDiff[] | null>(null);
  const [msg, setMsg] = useState('');
  const base = `/api/games/${encodeURIComponent(gameId)}/versions`;
  const load = async (before?: string) => {
    const p = await api<Page<VersionView>>('GET', `${base}${before ? `?before=${before}` : ''}`);
    setItems((o) => (before ? [...o, ...p.items] : p.items));
    setNext(p.next);
  };
  useEffect(() => void load().catch((e: Error) => setMsg(e.message)), [gameId]);
  useEvents(gameId, (e) => {
    if (e.type === 'data.version') void load();
  });
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setMsg('');
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const pick = (n: number) => setSel((s) => (s.includes(n) ? s.filter((x) => x !== n) : [...s.slice(-1), n]));
  const compare = async () => {
    const [a, b] = [...sel].sort((x, y) => x - y);
    const r = await api<{ changes: ObjectDiff[] }>('GET', `${base}/${a}/diff/${b}`);
    setDiff(r.changes);
  };
  return (
    <div>
      <div className="row">
        <button
          className="ghost"
          disabled={sel.length !== 2}
          onClick={() => void compare().catch((e: Error) => setMsg(e.message))}
        >
          So sánh 2 mốc đã chọn
        </button>
      </div>
      {msg && <p className="alert">{msg}</p>}
      {diff && (
        <ul className="diff">
          {diff.length === 0 && <li className="muted">Không khác nhau.</li>}
          {diff.map((c, i) => (
            <li key={i}>
              <b>{KIND[c.kind]}</b> {c.file}
              {c.pointer}
              {c.id ? ` [${c.id}]` : ''}
              {c.fields ? `: ${c.fields.join(', ')}` : ''}
            </li>
          ))}
        </ul>
      )}
      <ol className="timeline" reversed>
        {items.map((v) => (
          <li key={v.n}>
            <label>
              <input type="checkbox" checked={sel.includes(v.n)} onChange={() => pick(v.n)} /> #{v.n}
            </label>{' '}
            {v.starred ? '★ ' : ''}
            {v.name ? <b>{v.name} </b> : null}
            <span className="muted">
              {fmt.format(new Date(v.at))} · {SRC[v.source] ?? v.source}
            </span>{' '}
            {v.summary}
            {canEdit && (
              <span className="row">
                <button
                  className="ghost"
                  onClick={() => void act(() => api('PATCH', `${base}/${v.n}`, { starred: !v.starred }))}
                >
                  {v.starred ? 'Bỏ sao' : 'Gắn sao'}
                </button>
                <button
                  className="ghost"
                  onClick={() => {
                    const name = prompt('Tên mốc', v.name ?? '');
                    if (name !== null) void act(() => api('PATCH', `${base}/${v.n}`, { name }));
                  }}
                >
                  Đặt tên
                </button>
                {v.n !== items[0]?.n && (
                  <button
                    className="ghost"
                    onClick={() => {
                      if (confirm(`Khôi phục #${v.n}? Một mốc mới sẽ được tạo, lịch sử giữ nguyên.`))
                        void act(() => api('POST', `${base}/${v.n}/restore`));
                    }}
                  >
                    Khôi phục
                  </button>
                )}
              </span>
            )}
          </li>
        ))}
      </ol>
      {next && (
        <button className="ghost" onClick={() => void load(next)}>
          Xem mốc cũ hơn
        </button>
      )}
    </div>
  );
}
