// Thẻ đề xuất thay đổi SCR-INT-01 (UIUX-03 WF-INT-01; FR-WEB-12, 62, FR-INT-24…26, 33, AC-08-03; UXR-INT-01). T-0085.
// Mặc định chọn hết; bỏ cha → bỏ con, chọn con → chọn cha (phụ thuộc). Không gì được áp trước khi bấm Duyệt.
import { useEffect, useRef, useState } from 'react';

import { impactLabel, type ProposalView } from '@gamestudio/web-shared';

import { api } from '../api.js';
import { useEditorCtx } from './use-editor.js';

const KIND = { them: 'Thêm', sua: 'Sửa', xoa: 'Xoá' } as const;

/** Bỏ chọn op → bỏ mọi op phụ thuộc nó (đệ quy); chọn op → chọn các op nó phụ thuộc. */
export function toggle(p: ProposalView, sel: ReadonlySet<string>, opId: string): Set<string> {
  const out = new Set(sel);
  const walk = (id: string, on: boolean) => {
    if (on ? out.has(id) : !out.has(id)) return;
    if (on) out.add(id);
    else out.delete(id);
    if (on) p.ops.find((o) => o.opId === id)?.dependsOn.forEach((d) => walk(d, true));
    else p.ops.filter((o) => o.dependsOn.includes(id)).forEach((o) => walk(o.opId, false));
  };
  walk(opId, !out.has(opId));
  return out;
}

export function ProposalCard({
  id,
  onRetry,
  initial,
}: {
  id: string;
  onRetry?: (request: string) => void;
  initial?: ProposalView;
}) {
  const { gameId, s, bridge } = useEditorCtx();
  const [p, setP] = useState<ProposalView | null>(initial ?? null);
  const [sel, setSel] = useState<Set<string>>(new Set(initial?.ops.map((o) => o.opId) ?? []));
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [undoRej, setUndoRej] = useState(false);
  const rejTimer = useRef<number | null>(null);
  const url = `/api/games/${encodeURIComponent(gameId)}/proposals/${encodeURIComponent(id)}`;
  useEffect(() => {
    api<ProposalView>('GET', url).then(
      (x) => {
        setP(x);
        setSel(new Set(x.ops.map((o) => o.opId)));
      },
      (e: Error) => setMsg(e.message),
    );
  }, [id]);
  // FR-WEB-62: thẻ có baseVersion cũ hiện ngay Hết hạn.
  const expired = p?.status === 'HetHan' || (p?.status === 'ChoDuyet' && s.version !== p.baseVersion);
  if (!p) return <div className="proposal muted">{msg || 'Đang tải đề xuất…'}</div>;

  const approve = async (all: boolean) => {
    setBusy(true);
    setMsg('');
    try {
      const r = await api<{ proposal: ProposalView; pulledIn: string[] }>(
        'POST',
        `${url}/approve`,
        all ? {} : { opIds: [...sel] },
      );
      setP(r.proposal);
      if (r.pulledIn.length) setMsg(`Đã kèm thao tác phụ thuộc: ${r.pulledIn.join(', ')}.`);
    } catch (e) {
      setMsg((e as Error).message);
      setP(await api<ProposalView>('GET', url));
    } finally {
      setBusy(false);
    }
  };
  const reject = () => {
    setUndoRej(true);
    rejTimer.current = window.setTimeout(() => {
      setUndoRej(false);
      void api<ProposalView>('POST', `${url}/reject`).then(setP, (e: Error) => setMsg(e.message));
    }, 5000);
  };
  const decided = p.status === 'DaDuyet' || p.status === 'DuyetMotPhan' || p.status === 'DaBo';
  const allSel = sel.size === p.ops.length;
  const label = p.task === 'dialogue_draft' ? 'Nháp hội thoại · AI' : 'Đề xuất · AI';
  return (
    <div className={`proposal ${expired ? 'expired' : ''}`} aria-label="Đề xuất thay đổi">
      <div className="row between">
        <strong>{label}</strong>
        <span className="muted">
          {new Date(p.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
        </span>
      </div>
      <p>{p.summary}</p>
      {p.major && <p className="badge danger">▲ Thay đổi lớn · Brief sẽ cần xác nhận lại</p>}
      <ul className="ops">
        {p.ops.map((o) => (
          <li
            key={o.opId}
            className={o.dependsOn.length ? 'dep' : ''}
            onMouseEnter={() => bridge?.highlight(o.target.objectId ?? null)}
            onMouseLeave={() => bridge?.highlight(null)}
          >
            <label title={o.dependsOn.length ? `Phụ thuộc ${o.dependsOn.join(', ')}: chọn/bỏ cùng nhau` : undefined}>
              <input
                type="checkbox"
                disabled={decided || expired || s.readonly}
                checked={decided ? (p.appliedOps ?? []).includes(o.opId) : sel.has(o.opId)}
                onChange={() => setSel(toggle(p, sel, o.opId))}
              />{' '}
              {o.dependsOn.length > 0 && '└ '}
              {o.label.startsWith(KIND[o.kind]) ? o.label : `${KIND[o.kind]} ${o.label}`}
            </label>
            <span className={o.impact.runtimeOnly ? 'badge ok' : 'badge'}>
              {o.impact.runtimeOnly ? '⚡ Áp ngay' : '⟳ Cần build'}
            </span>
          </li>
        ))}
      </ul>
      {p.rejectedOps.length > 0 && (
        <p className="muted">
          Bỏ qua {p.rejectedOps.length} thao tác không hợp lệ:{' '}
          {p.rejectedOps.map((r) => `${r.label} (${r.detail})`).join('; ')}
        </p>
      )}
      <p className="muted">Ảnh hưởng: {impactLabel(p.impact)}</p>
      {p.briefUpdate && (
        <details open>
          <summary>
            Cập nhật brief v{p.briefUpdate.fromVersion} → v{p.briefUpdate.fromVersion + 1}
          </summary>
          <ul>
            {p.briefUpdate.changes.map((c) => (
              <li key={c.field}>
                {c.field}: {JSON.stringify(c.old)} → {JSON.stringify(c.new)}
              </li>
            ))}
          </ul>
        </details>
      )}
      {expired && !decided && (
        <p className="warn">
          ⊘ Game đã đổi sau khi đề xuất được tạo.{' '}
          {onRetry && (
            <button className="ghost" onClick={() => onRetry(p.request)}>
              Tạo lại đề xuất
            </button>
          )}
        </p>
      )}
      {p.status === 'DaDuyet' && <p className="ok">✓ Đã duyệt · #{p.appliedVersion}</p>}
      {p.status === 'DuyetMotPhan' && <p className="ok">✓ Đã duyệt một phần · #{p.appliedVersion}</p>}
      {p.status === 'DaBo' && <p className="muted">⊘ Đã bỏ</p>}
      {!decided && !expired && !s.readonly && (
        <div className="row">
          {undoRej ? (
            <button className="ghost" onClick={() => (window.clearTimeout(rejTimer.current ?? 0), setUndoRej(false))}>
              Đã bỏ · Hoàn tác (5 s)
            </button>
          ) : (
            <>
              <button disabled={busy || !allSel} onClick={() => void approve(true)}>
                {p.briefUpdate ? 'Duyệt và cập nhật brief' : 'Duyệt'}
              </button>
              <button className="ghost" disabled={busy || allSel || sel.size === 0} onClick={() => void approve(false)}>
                Duyệt phần đã chọn
              </button>
              <button className="ghost" disabled={busy} onClick={reject}>
                Bỏ
              </button>
            </>
          )}
        </div>
      )}
      {s.readonly && !decided && <p className="muted">Cần giữ quyền sửa để duyệt (ERR-WEB-06).</p>}
      {msg && <p className="alert">{msg}</p>}
    </div>
  );
}
