// Bảng cân bằng SCR-CBT-02 (UIUX-03 WF-CBT-02; FR-CBT-28; DTO-CBT-04 CSV; SRS-06 v1.1 mục 2.1 thử đòn). Chỉ hiện khi bật
// chiến đấu/săn (panel-registry). Sửa tại ô (giới hạn từ schema), nhập CSV xem trước khác biệt trước khi áp. T-0086.
import { useState } from 'react';

import {
  BALANCE_COLUMNS,
  COLUMN_LIMITS,
  parseCsv,
  ptr,
  rowsOf,
  simulateHit,
  toCsv,
  type CsvParse,
  type JsonPatchOp,
} from '@gamestudio/web-shared';

import { NumField } from './fields.js';
import { useEditorCtx } from './use-editor.js';

export function BalancePanel() {
  const { core, s } = useEditorCtx();
  const rows = rowsOf(s.doc);
  const [imp, setImp] = useState<{ parse: CsvParse; ops: JsonPatchOp[] } | null>(null);
  const [hit, setHit] = useState({ a: '', t: '', w: 0 });
  const setCell = (file: string, col: string, v: number | undefined) => {
    const prev: Record<string, unknown> = { ...((s.doc[file] as { combat?: object }).combat ?? {}) };
    const c = Object.fromEntries(Object.entries({ ...prev, [col]: v }).filter(([, x]) => x !== undefined));
    core.apply([{ op: 'add', path: ptr(file, 'combat'), value: c }], `Cân bằng ${col}`);
  };
  const exportCsv = () => {
    const blob = new Blob(['\uFEFF' + toCsv(rows)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'can-bang.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const importCsv = async (f: File) => {
    const parse = parseCsv(await f.text());
    const ops: JsonPatchOp[] = [];
    for (const r of parse.rows) {
      const row = rows.find((x) => x.kind === r.kind && x.id === r.id);
      if (!row) {
        parse.errors.push({ line: 0, message: `${r.kind} "${r.id}" không có trong game` });
        continue;
      }
      const cur = (s.doc[row.file] as { combat?: object }).combat ?? {};
      ops.push({ op: 'add', path: ptr(row.file, 'combat'), value: { ...cur, ...r.values } });
      if (r.invulnerable !== row.invulnerable)
        ops.push({ op: 'add', path: ptr(row.file, 'invulnerable'), value: r.invulnerable });
    }
    setImp({ parse, ops });
  };
  const ra = rows.find((r) => r.id === hit.a);
  const rt = rows.find((r) => r.id === hit.t);
  const sim = ra && rt ? simulateHit(ra.values.atk ?? 0, hit.w, rt.values.def ?? 0, rt.values.hp ?? 1) : null;
  return (
    <div className="panel balance">
      <div className="row">
        <button className="ghost" onClick={exportCsv}>
          Xuất CSV
        </button>
        <label className="ghost button">
          Nhập CSV{' '}
          <input
            type="file"
            accept=".csv,text/csv"
            hidden
            disabled={s.readonly}
            onChange={(e) => e.target.files?.[0] && void importCsv(e.target.files[0])}
          />
        </label>
      </div>
      {imp && (
        <div className="dialog" role="dialog" aria-label="Xem trước nhập CSV">
          <p>
            {imp.ops.length} thay đổi sẽ áp · {imp.parse.errors.length} dòng lỗi (không áp)
          </p>
          <ul>
            {imp.parse.errors.map((e, i) => (
              <li key={i} className="alert">
                Dòng {e.line}: {e.message}
              </li>
            ))}
          </ul>
          <button
            disabled={imp.ops.length === 0}
            onClick={() => (core.apply(imp.ops, 'Nhập CSV cân bằng'), setImp(null))}
          >
            Áp
          </button>
          <button className="ghost" onClick={() => setImp(null)}>
            Huỷ
          </button>
        </div>
      )}
      <table className="grid">
        <thead>
          <tr>
            <th>Tên</th>
            {BALANCE_COLUMNS.map((c) => (
              <th key={c} title={`${COLUMN_LIMITS[c][0]}–${COLUMN_LIMITS[c][1]}`}>
                {c}
              </th>
            ))}
            <th>Bất tử</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.file}>
              <td>{r.name}</td>
              {BALANCE_COLUMNS.map((c) => (
                <td key={c}>
                  <NumField
                    label=""
                    value={r.values[c]}
                    min={COLUMN_LIMITS[c][0]}
                    max={COLUMN_LIMITS[c][1]}
                    disabled={s.readonly}
                    onCommit={(v) => setCell(r.file, c, v)}
                  />
                </td>
              ))}
              <td>
                <input
                  type="checkbox"
                  aria-label={`Bất tử ${r.name}`}
                  disabled={s.readonly}
                  checked={r.invulnerable}
                  onChange={(e) =>
                    core.apply([{ op: 'add', path: ptr(r.file, 'invulnerable'), value: e.target.checked }], 'Bất tử')
                  }
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <fieldset>
        <legend>Thử đòn</legend>
        <div className="row wrap">
          <select aria-label="Người đánh" value={hit.a} onChange={(e) => setHit({ ...hit, a: e.target.value })}>
            <option value="">Người đánh</option>
            {rows.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <NumField
            label="Vũ khí (sát thương)"
            value={hit.w}
            min={0}
            max={1000}
            onCommit={(v) => setHit({ ...hit, w: v ?? 0 })}
          />
          <select aria-label="Mục tiêu" value={hit.t} onChange={(e) => setHit({ ...hit, t: e.target.value })}>
            <option value="">Mục tiêu</option>
            {rows.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
        {sim && ra && rt && (
          <p>
            {ra.name} → {rt.name} = {sim.dmg} sát thương, {rt.invulnerable ? 'bất tử' : `${sim.hits} đòn`}
          </p>
        )}
      </fieldset>
    </div>
  );
}
