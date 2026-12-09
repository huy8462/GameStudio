// Duyệt asset SCR-AST-01 (UIUX-03 WF-AST-01; FR-AST-34 Duyệt/Từ chối kèm lý do + lịch sử, FR-AST-33 vòng duyệt rủi ro
// cao, FR-AST-35 duyệt cả lưới biến thể nhỏ; ERR-AST-08; FR-WEB-15 mở từ thông báo chat). T-0087.
import { useEffect, useState } from 'react';

import { api } from '../api.js';
import { useEvents } from '../sse.js';
import { useEditorCtx } from './use-editor.js';

interface Asset {
  assetId: string;
  version: number;
  name: string;
  status: 'ChoDuyet' | 'DaDuyet' | 'TuChoi';
  risk: 'thuong' | 'cao';
  round: number;
  rounds: number;
  metrics: Record<string, { value?: number; result?: string } | number>;
  source: { origin?: string; license?: string };
  images: string[];
  minorVariant: boolean;
}
const REASONS = [
  ['lech_phong_cach', 'Lệch phong cách'],
  ['vuot_ngan_sach', 'Vượt ngân sách'],
  ['loi_hinh', 'Lỗi hình'],
  ['khac', 'Khác'],
] as const;
const FILTERS = [
  ['ChoDuyet', 'Chờ duyệt'],
  ['cao', 'Rủi ro cao'],
  ['TuChoi', 'Bị từ chối'],
] as const;

export function AssetReview() {
  const { gameId, canEdit } = useEditorCtx();
  const [items, setItems] = useState<Asset[]>([]);
  const [f, setF] = useState<(typeof FILTERS)[number][0]>('ChoDuyet');
  const [rej, setRej] = useState<{ a: Asset; reason: string; note: string } | null>(null);
  const [hist, setHist] = useState<{
    id: string;
    rows: { decision: string; reason: string | null; at: string }[];
  } | null>(null);
  const [msg, setMsg] = useState('');
  const base = `/api/games/${encodeURIComponent(gameId)}/assets`;
  const load = () =>
    api<{ items: Asset[] }>('GET', base).then(
      (r) => setItems(r.items),
      (e: Error) => setMsg(e.message),
    );
  useEffect(() => void load(), [gameId]);
  useEvents(gameId, (e) => (e.type === 'asset.pending' || e.type === 'asset.reviewed') && void load());
  const shown = items.filter((a) => (f === 'cao' ? a.risk === 'cao' && a.status === 'ChoDuyet' : a.status === f));
  const count = (k: string) =>
    items.filter((a) => (k === 'cao' ? a.risk === 'cao' && a.status === 'ChoDuyet' : a.status === k)).length;
  const review = async (a: Asset, body: object) => {
    setMsg('');
    try {
      await api('POST', `${base}/${encodeURIComponent(a.assetId)}/${a.version}/review`, body);
      setRej(null);
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const gridOk = shown.length > 0 && f === 'ChoDuyet' && shown.every((a) => a.minorVariant && a.risk !== 'cao');
  const grid = async () => {
    if (!window.confirm(`Duyệt ${shown.length} biến thể?`)) return;
    await api('POST', `${base}/approve-grid`, {
      items: shown.map((a) => ({ assetId: a.assetId, version: a.version })),
    }).catch((e: Error) => setMsg(e.message));
    await load();
  };
  return (
    <div className="panel assets-review">
      <div className="tabs">
        {FILTERS.map(([k, l]) => (
          <button key={k} className={f === k ? 'on' : ''} onClick={() => setF(k)}>
            {l} ({count(k)})
          </button>
        ))}
        {canEdit && (
          <button className="ghost" disabled={!gridOk} onClick={() => void grid()}>
            Duyệt cả lưới
          </button>
        )}
      </div>
      {msg && <p className="alert">{msg}</p>}
      {shown.length === 0 && <p className="muted">Không có asset chờ duyệt.</p>}
      <div className="cards">
        {shown.map((a) => (
          <div key={`${a.assetId}@${a.version}`} className="card asset-card">
            <strong>
              {a.name} · v{a.version} {a.risk === 'cao' && '▲'} · vòng {Math.min(a.round + 1, a.rounds)}/{a.rounds}
            </strong>
            <div className="turntable">
              {a.images.map((_, i) => (
                <img
                  key={i}
                  alt={`${a.name} góc ${i}`}
                  loading="lazy"
                  src={`${base}/${encodeURIComponent(a.assetId)}/${a.version}/image/${i}`}
                />
              ))}
            </div>
            <p className="muted">
              {Object.entries(a.metrics)
                .map(
                  ([k, v]) =>
                    `${k} ${typeof v === 'number' ? v : `${v.value ?? ''} ${v.result === 'fail' ? '✕' : v.result === 'warn' ? '⚠' : '✓'}`}`,
                )
                .join(' · ')}
            </p>
            <p className="muted">
              Nguồn: {a.source.origin ?? '—'} · {a.source.license ?? '—'}
            </p>
            <div className="row">
              <button
                className="link"
                onClick={() =>
                  api<{ items: { decision: string; reason: string | null; at: string }[] }>(
                    'GET',
                    `${base}/${encodeURIComponent(a.assetId)}/history`,
                  ).then((r) => setHist({ id: a.assetId, rows: r.items }))
                }
              >
                Lịch sử
              </button>
              {canEdit && a.status === 'ChoDuyet' && (
                <>
                  <button className="ghost" onClick={() => setRej({ a, reason: '', note: '' })}>
                    Từ chối…
                  </button>
                  <button onClick={() => void review(a, { decision: 'duyet' })}>Duyệt</button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
      {rej && (
        <div className="dialog" role="dialog" aria-label="Lý do từ chối">
          {REASONS.map(([k, l]) => (
            <label key={k}>
              <input
                type="radio"
                name="ly-do"
                checked={rej.reason === k}
                onChange={() => setRej({ ...rej, reason: k })}
              />{' '}
              {l}
            </label>
          ))}
          <input
            aria-label="Ghi chú"
            maxLength={300}
            value={rej.note}
            onChange={(e) => setRej({ ...rej, note: e.target.value })}
          />
          <button onClick={() => void review(rej.a, { decision: 'tu_choi', reason: rej.reason, note: rej.note })}>
            Từ chối
          </button>
          <button className="ghost" onClick={() => setRej(null)}>
            Huỷ
          </button>
        </div>
      )}
      {hist && (
        <div className="dialog" role="dialog" aria-label="Lịch sử duyệt">
          <ul>
            {hist.rows.map((r, i) => (
              <li key={i}>
                {new Date(r.at).toLocaleString('vi-VN')} · {r.decision === 'duyet' ? 'Duyệt' : 'Từ chối'}{' '}
                {r.reason ?? ''}
              </li>
            ))}
          </ul>
          <button className="ghost" onClick={() => setHist(null)}>
            Đóng
          </button>
        </div>
      )}
    </div>
  );
}
