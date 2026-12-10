// Editor môi trường SCR-WLD-01 (FR-WLD-36: form theo nhóm, mặc định, min–max, đơn vị; FR-WLD-38: nhãn ảnh hưởng runtime/
// build:<bước>, thay đổi runtime áp nóng, build gắn nhãn "cần build"). Ghi world.json/palette.json qua EditorCore. T-0094.
import { useState } from 'react';

import {
  checkEnvValue,
  ENV_FIELDS,
  ENV_GROUP_VI,
  envImpact,
  getAt,
  paletteFields,
  ptr,
  setOp,
  type EnvField,
  type EnvGroup,
} from '@gamestudio/web-shared';

import { useEditorCtx } from './use-editor.js';

const pathOf = (f: EnvField) => ptr(f.file, ...f.pointer.split('/').slice(1));

function FieldRow({
  f,
  disabled,
  onCommit,
}: {
  f: EnvField;
  disabled: boolean;
  onCommit(f: EnvField, v: unknown): void;
}) {
  const { s } = useEditorCtx();
  const cur = getAt(s.doc, pathOf(f));
  const val = cur === undefined ? f.default : cur;
  const [txt, setTxt] = useState<string | null>(null);
  const shown = txt ?? String(val);
  const parsed = f.kind === 'number' || f.kind === 'int' ? Number(shown.replace(',', '.')) : shown;
  const err = txt === null ? null : checkEnvValue(f, parsed);
  const commit = () => {
    if (txt === null || err) return;
    setTxt(null);
    if (parsed !== val) onCommit(f, parsed);
  };
  const badge =
    f.effect === 'runtime' ? (
      <span className="badge ok">⚡ Áp ngay</span>
    ) : (
      <span className="badge" title={f.effect}>
        ⟳ {f.effect.slice(6)}
      </span>
    );
  return (
    <label className="field">
      <span>
        {f.label} {f.unit ? <small className="muted">({f.unit})</small> : null} {badge}
      </span>
      {f.kind === 'bool' ? (
        <input
          type="checkbox"
          disabled={disabled}
          checked={val === true}
          onChange={(e) => onCommit(f, e.target.checked)}
        />
      ) : f.kind === 'enum' ? (
        <select disabled={disabled} value={String(val)} onChange={(e) => onCommit(f, e.target.value)}>
          {(f.options ?? []).map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      ) : f.kind === 'color' ? (
        <input type="color" disabled={disabled} value={String(val)} onChange={(e) => onCommit(f, e.target.value)} />
      ) : (
        <input
          inputMode="decimal"
          disabled={disabled}
          aria-invalid={!!err}
          value={shown}
          onChange={(e) => setTxt(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
        />
      )}
      {err ? (
        <small className="alert">{err}</small>
      ) : (
        <small className="muted">
          {f.min !== undefined ? `${f.min}–${f.max} · ` : ''}mặc định {String(f.default)}
        </small>
      )}
    </label>
  );
}

export function EnvPanel() {
  const { s, core, canEdit } = useEditorCtx();
  const [changed, setChanged] = useState<EnvField[]>([]);
  const fields = [...ENV_FIELDS, ...paletteFields(s.doc['palette.json'])].filter((f) => {
    // Trường của phần tử mảng (water/0, vegetation/0, timeOfDay/0) chỉ hiện khi phần tử có.
    const m = /^(\/\w+\/0)\//.exec(f.pointer);
    return !m || getAt(s.doc, ptr(f.file, ...(m[1] as string).split('/').slice(1))) !== undefined;
  });
  const commit = (f: EnvField, v: unknown) => {
    core.apply([setOp(pathOf(f), v)], `Môi trường: ${f.label}`);
    setChanged((c) => [...c, f]);
  };
  const imp = envImpact(changed);
  const groups = [...new Set(fields.map((f) => f.group))] as EnvGroup[];
  return (
    <div className="stack">
      {changed.length > 0 && (
        <p className={imp.runtimeOnly ? 'muted' : 'alert'}>
          {imp.runtimeOnly
            ? 'Thay đổi áp ngay vào khung xem trước.'
            : `Cần build: ${imp.buildSteps.join(', ')} (xem ước lượng ở Tiến độ).`}
        </p>
      )}
      {groups.map((g) => (
        <fieldset key={g}>
          <legend>{ENV_GROUP_VI[g]}</legend>
          {fields
            .filter((f) => f.group === g)
            .map((f) => (
              <FieldRow key={`${f.file}${f.pointer}`} f={f} disabled={!canEdit || s.readonly} onCommit={commit} />
            ))}
        </fieldset>
      ))}
    </div>
  );
}
