// Khung xem trước (FR-WEB-16, 18…20; WF-WEB-05 khung giữa; TSD-08 §3.4): player Unity cùng engineVersion trong iframe cùng
// nguồn; chế độ người chơi/góc QA, chọn zone, tua giờ, giả lập tier, khung điện thoại 412×915, lớp phủ số đo so ngân sách
// tier (tô đỏ khi vượt), QR + link điện thoại (token 24 giờ). T-0080.
import { useEffect, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';

import { TIER_IDS, type TierId } from '@gamestudio/web-shared';

import { api } from '../api.js';
import { useEvents } from '../sse.js';
import { EditorBridge, overBudget, playerUrl, type LiveStats, type PreviewState } from './editor-bridge.js';

interface PreviewInfo {
  engine: { version: string; playerUrl: string };
  build: { buildId: string; at: string | null; dataVersion: number; manifestUrl: string } | null;
}
type Data = Record<string, unknown>;
type View = { id: string; pos: number[]; yaw: number; pitch: number };

function budgetsOf(data: Data | null, tier: string) {
  const t = ((data?.['budgets.json'] as { tiers?: Record<string, Record<string, number>> } | undefined)?.tiers ?? {})[
    tier
  ];
  return t ? { drawCalls: t['drawCalls'], tris: t['trisTotal'], memMB: t['memoryMB'], fps: t['fpsTarget'] } : {};
}

export interface PreviewHooks {
  /** W3: nhận cầu nối khi player sẵn sàng (editor dùng chung). */
  onBridge?: (b: EditorBridge | null) => void;
  /** W3: chế độ biên tập (bay tự do, chọn, gizmo). */
  editing?: boolean;
  /** W3: thả asset (FR-WEB-23): ref + toạ độ trong khung. */
  /** x, y: phần khung 0..1 (gốc trên-trái). */
  onDropAsset?: (ref: string, x: number, y: number) => void;
}

export function PreviewPanel({ gameId, onBridge, editing, onDropAsset }: { gameId: string } & PreviewHooks) {
  const [info, setInfo] = useState<PreviewInfo | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [s, setS] = useState<Omit<PreviewState, 'manifestUrl'>>({ tier: 'auto', camera: 'player' });
  const [phone, setPhone] = useState(false);
  const [stats, setStats] = useState<LiveStats | null>(null);
  const [qr, setQr] = useState<{ url: string; svg: string; expiresAt: string } | null>(null);
  const [msg, setMsg] = useState('');
  const frame = useRef<HTMLIFrameElement>(null);
  const [dragging, setDragging] = useState(false);
  const bridgeRef = useRef<EditorBridge | null>(null);
  const [free, setFree] = useState(true);
  useEffect(() => {
    const on = () => setDragging(true);
    const off = () => setDragging(false);
    window.addEventListener('dragstart', on);
    window.addEventListener('dragend', off);
    return () => (window.removeEventListener('dragstart', on), window.removeEventListener('dragend', off));
  }, []);
  const base = `/api/games/${encodeURIComponent(gameId)}`;
  const load = () => api<PreviewInfo>('GET', `${base}/preview`).then(setInfo, (e: Error) => setMsg(e.message));
  useEffect(() => {
    void load();
    api<{ data: Data }>('GET', `${base}/data`).then(
      (r) => setData(r.data),
      () => undefined,
    );
  }, [gameId]);
  useEvents(gameId, (e) => {
    if (e.type === 'job.done') void load(); // FR-WEB-16: nạp bản build mới nhất
  });

  const world = data?.['world.json'] as { zones?: { id: string }[]; timeOfDay?: { id: string }[] } | undefined;
  const views = (data?.['qa/views.json'] as View[] | undefined) ?? [];
  const tierForBudget = s.tier === 'auto' ? 'vua' : s.tier;
  const over = stats ? overBudget(stats, budgetsOf(data, tierForBudget)) : [];
  const src = info?.build ? playerUrl(info.engine.playerUrl, { manifestUrl: info.build.manifestUrl, ...s }) : null;

  const onLoad = () => {
    const f = frame.current;
    if (!f) return;
    const b = new EditorBridge(f);
    b.on('state', (d) => {
      if ((d as { state?: string }).state !== 'DangChay') return;
      b.stats(1000);
      if (editing) b.editMode(true);
      bridgeRef.current = b;
      onBridge?.(b);
    });
    b.on('stats', (d) => setStats(d as LiveStats));
  };
  const tod = (id: string) => {
    setS((x) => ({ ...x, tod: id }));
    if (frame.current) new EditorBridge(frame.current).setTimeOfDay(id); // sống, không nạp lại
  };
  const mobile = async () => {
    try {
      const r = await api<{ url: string; expiresAt: string }>('POST', `${base}/preview-token`);
      const q = qrcode(0, 'M');
      q.addData(r.url);
      q.make();
      setQr({ ...r, svg: q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) });
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  if (!info) return <p className="muted">{msg || 'Đang tải…'}</p>;
  if (!info.build)
    return (
      <div className="empty">
        <p>Chưa có bản build để xem trước.</p>
        <p className="muted">Mở tab Job và bấm "Build" (zone đầu tiên).</p>
      </div>
    );
  return (
    <div className="preview">
      <div className="row wrap">
        {editing && (
          <button
            className="ghost"
            title="MOD-RTM-16: bay tự do để biên tập, hoặc chơi thử bằng camera người chơi"
            onClick={() => {
              bridgeRef.current?.setCamera(free ? 'player' : 'free');
              bridgeRef.current?.editMode(!free);
              setFree(!free);
            }}
          >
            {free ? '▶ Chơi thử' : '✥ Bay tự do'}
          </button>
        )}
        <select
          aria-label="Chế độ camera"
          value={s.camera}
          onChange={(e) => setS((x) => ({ ...x, camera: e.target.value as 'player' | 'qa' }))}
        >
          <option value="player">Người chơi</option>
          <option value="qa" disabled={views.length === 0}>
            Góc chuẩn QA
          </option>
        </select>
        {s.camera === 'qa' && (
          <select
            aria-label="Góc QA"
            value={s.view ?? ''}
            onChange={(e) => setS((x) => ({ ...x, view: e.target.value }))}
          >
            <option value="">Chọn góc</option>
            {views.map((v) => (
              <option key={v.id} value={[...v.pos, v.yaw, v.pitch].join(',')}>
                {v.id}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="Zone"
          value={s.zone ?? ''}
          onChange={(e) =>
            setS((x) => ({ ...x, ...(e.target.value ? { zone: e.target.value } : { zone: undefined }) }))
          }
        >
          <option value="">Zone xuất phát</option>
          {(world?.zones ?? []).map((z) => (
            <option key={z.id}>{z.id}</option>
          ))}
        </select>
        <select aria-label="Giờ trong game" value={s.tod ?? ''} onChange={(e) => tod(e.target.value)}>
          <option value="">Giờ mặc định</option>
          {(world?.timeOfDay ?? []).map((t) => (
            <option key={t.id}>{t.id}</option>
          ))}
        </select>
        <select
          aria-label="Giả lập tier"
          value={s.tier}
          onChange={(e) => setS((x) => ({ ...x, tier: e.target.value as TierId | 'auto' }))}
        >
          <option value="auto">Tier tự động</option>
          {TIER_IDS.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <label>
          <input type="checkbox" checked={phone} onChange={(e) => setPhone(e.target.checked)} /> Khung điện thoại
        </label>
        <button className="ghost" onClick={() => void mobile()}>
          Mở trên điện thoại
        </button>
      </div>
      {msg && <p className="alert">{msg}</p>}
      <div className={phone ? 'frame phone' : 'frame'}>
        {dragging && onDropAsset && (
          // iframe nuốt sự kiện kéo thả: phủ một lớp trong lúc kéo để nhận vị trí thả (FR-WEB-23).
          <div
            className="drop-overlay"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const ref = e.dataTransfer.getData('application/x-gs-asset');
              const r = frame.current?.getBoundingClientRect();
              if (ref && r) onDropAsset(ref, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
            }}
          >
            Thả để đặt vào cảnh
          </div>
        )}
        {src && <iframe key={src} ref={frame} title="Xem trước game" src={src} onLoad={onLoad} allow="fullscreen" />}
        {stats && (
          <div className="overlay" aria-live="polite">
            <span className={over.includes('fps') ? 'over' : ''}>{stats.fps} fps</span>
            <span className={over.includes('drawCalls') ? 'over' : ''}>{stats.drawCalls} draw</span>
            <span className={over.includes('tris') ? 'over' : ''}>{Math.round(stats.tris / 1000)}k tri</span>
            <span className={over.includes('memMB') ? 'over' : ''}>{stats.memMB} MB</span>
            <span className="muted">so tier {tierForBudget}</span>
          </div>
        )}
      </div>
      <p className="muted">
        Bản build {info.build.buildId} · dữ liệu v{info.build.dataVersion} · player {info.engine.version}
      </p>
      {qr && (
        <div className="dialog" role="dialog" aria-label="Mở trên điện thoại">
          {/* SVG do thư viện QR sinh từ URL của chính máy chủ (không có dữ liệu người dùng). */}
          <img
            alt="Mã QR mở bản xem trước"
            src={`data:image/svg+xml;utf8,${encodeURIComponent(qr.svg)}`}
            width={220}
            height={220}
          />
          <p>
            <a href={qr.url}>{qr.url}</a>
          </p>
          <p className="muted">
            Hết hạn {new Date(qr.expiresAt).toLocaleString('vi-VN')}. Số đo trên điện thoại được gửi về Studio.
          </p>
          <button className="ghost" onClick={() => setQr(null)}>
            Đóng
          </button>
        </div>
      )}
    </div>
  );
}
