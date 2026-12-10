// Nhập game có sẵn (UC-WEB-11; FR-WEB-66, 67, 69; SCR-WEB-20 NhapGame): chọn .zip (gói xuất hoặc thư mục games/<id>/),
// tải theo phần 8 MB, kiểm (báo cáo trước khi ghi), rồi nhập thành game mới hoặc cập nhật game đã có (xem khác biệt
// trước khi áp). Game chưa có brief → nút "Suy brief nháp" qua cầu nối Claude Code (FR-INT-32). T-0092.
import { useState } from 'react';

import { UPLOAD_PART_BYTES, type ImportValidateRes } from '@gamestudio/web-shared';

import { api, type ApiFailure } from '../api.js';

async function uploadFile(f: File, onPct: (p: number) => void): Promise<string> {
  const u = await api<{ id: string }>('POST', '/api/uploads');
  const n = Math.max(1, Math.ceil(f.size / UPLOAD_PART_BYTES));
  for (let k = 0; k < n; k++) {
    const r = await fetch(`/api/uploads/${u.id}/parts/${k}`, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/octet-stream' },
      body: f.slice(k * UPLOAD_PART_BYTES, (k + 1) * UPLOAD_PART_BYTES),
    });
    if (!r.ok) throw new Error('Tệp không hợp lệ.');
    onPct(Math.round(((k + 1) / n) * 100));
  }
  await api('POST', `/api/uploads/${u.id}/complete`);
  return u.id;
}

export function ImportPage() {
  const [pct, setPct] = useState(0);
  const [rep, setRep] = useState<ImportValidateRes | null>(null);
  const [into, setInto] = useState('');
  const [diff, setDiff] = useState<unknown[] | null>(null);
  const [msg, setMsg] = useState('');
  const fail = (e: unknown) => setMsg((e as ApiFailure).message);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setRep(null);
    setDiff(null);
    setMsg('');
    try {
      const id = await uploadFile(f, setPct);
      setRep(
        await api<ImportValidateRes>('POST', '/api/games/import/validate', { uploadId: id, ...(into ? { into } : {}) }),
      );
    } catch (e) {
      fail(e);
    }
  };
  const doImport = async () => {
    if (!rep) return;
    if (!into) {
      const r = await api<{ gameId: string; briefStatus: string }>('POST', '/api/games/import', {
        importToken: rep.importToken,
      }).catch(fail);
      if (r) location.hash = `#/game/${encodeURIComponent(r.gameId)}/${r.briefStatus === 'ChuaCo' ? 'tien-do' : ''}`;
      return;
    }
    const g = await api<{ currentVersion: number }>('GET', `/api/games/${encodeURIComponent(into)}`).catch(fail);
    if (!g) return;
    if (!diff) {
      const r = await api<{ diff: unknown[] }>('POST', `/api/games/${encodeURIComponent(into)}/import`, {
        importToken: rep.importToken,
      }).catch(fail);
      if (r) setDiff(r.diff);
      return;
    }
    const r = await api<{ version: number }>('POST', `/api/games/${encodeURIComponent(into)}/import`, {
      importToken: rep.importToken,
      baseVersion: g.currentVersion,
      confirm: true,
    }).catch(fail);
    if (r) location.hash = `#/game/${encodeURIComponent(into)}/phien-ban`;
  };
  return (
    <section className="card stack">
      <h2>Nhập game</h2>
      <label className="field">
        <span>Cập nhật game đã có (id, để trống = game mới)</span>
        <input value={into} onChange={(e) => setInto(e.target.value.trim())} placeholder="vd lang-que" />
      </label>
      <input type="file" accept=".zip,application/zip" onChange={(e) => void pick(e.target.files?.[0])} />
      {pct > 0 && pct < 100 && <progress max={100} value={pct} />}
      {msg && <p className="alert">{msg}</p>}
      {rep && (
        <div>
          <p>
            Kết quả kiểm:{' '}
            <strong>{rep.result === 'chan' ? 'Bị chặn' : rep.result === 'canNangCap' ? 'Cần nâng cấp' : 'Đạt'}</strong>{' '}
            · game <code>{rep.gameId ?? '?'}</code>{' '}
            {rep.gameIdExists && !into && <span className="muted">(đã có, sẽ tạo bản mới với id khác)</span>}
          </p>
          <p className="muted">
            {rep.counts.zones} zone · {rep.counts.npcs} NPC · {rep.counts.animals} loài · {rep.counts.assets} asset ·
            brief: {rep.hasBrief ? 'có' : 'chưa có (sẽ suy nháp)'}
          </p>
          {rep.missingProvenance.length > 0 && (
            <p className="alert">
              {rep.missingProvenance.length} asset thiếu provenance: vào Chờ duyệt, không vào build.
            </p>
          )}
          {rep.problems.length > 0 && (
            <ul>
              {rep.problems.map((p, i) => (
                <li key={i}>
                  <code>{p.path}</code> {p.message}
                </li>
              ))}
            </ul>
          )}
          {diff && <p>{diff.length} đối tượng khác so với phiên bản hiện tại.</p>}
          <button disabled={rep.result === 'chan'} onClick={() => void doImport()}>
            {into ? (diff ? 'Áp dụng (tạo phiên bản mới)' : 'Xem khác biệt') : 'Nhập thành game mới'}
          </button>
        </div>
      )}
    </section>
  );
}
