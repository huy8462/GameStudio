// Ô nhập dùng chung cho panel editor (CMP-GEN-02 rút gọn): số có min/max, chữ, chọn; ghi một OpGroup khi rời ô/Enter.
// T-0085.
import { useEffect, useState } from 'react';

export function NumField(p: {
  label: string;
  value: number | undefined;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  onCommit(v: number | undefined): void;
}) {
  const [v, setV] = useState(p.value === undefined ? '' : String(p.value));
  useEffect(() => setV(p.value === undefined ? '' : String(p.value)), [p.value]);
  const n = v.trim() === '' ? undefined : Number(v.replace(',', '.'));
  const bad =
    n !== undefined &&
    (!Number.isFinite(n) || (p.min !== undefined && n < p.min) || (p.max !== undefined && n > p.max));
  const commit = () => !bad && n !== p.value && p.onCommit(n);
  return (
    <label className="field">
      <span>{p.label}</span>
      <input
        inputMode="decimal"
        aria-invalid={bad}
        disabled={p.disabled}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
      {bad && (
        <small className="alert">
          {p.min ?? '−∞'}–{p.max ?? '∞'}
        </small>
      )}
    </label>
  );
}

export function TextField(p: {
  label: string;
  value: string | undefined;
  max?: number;
  disabled?: boolean;
  onCommit(v: string): void;
}) {
  const [v, setV] = useState(p.value ?? '');
  useEffect(() => setV(p.value ?? ''), [p.value]);
  const commit = () => v !== (p.value ?? '') && p.onCommit(v);
  return (
    <label className="field">
      <span>{p.label}</span>
      <input
        maxLength={p.max}
        disabled={p.disabled}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </label>
  );
}

export function SelectField<T extends string>(p: {
  label: string;
  value: T | undefined;
  options: readonly (readonly [T, string])[];
  disabled?: boolean;
  empty?: string;
  onCommit(v: T | undefined): void;
}) {
  return (
    <label className="field">
      <span>{p.label}</span>
      <select
        disabled={p.disabled}
        value={p.value ?? ''}
        onChange={(e) => p.onCommit((e.target.value || undefined) as T | undefined)}
      >
        {p.empty !== undefined && <option value="">{p.empty}</option>}
        {p.options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Huy hiệu ảnh hưởng theo tệp (FR-WEB-17, FR-WLD-38): "⚡ Áp ngay" hoặc "⟳ Cần build". */
export function ImpactBadge({ runtime }: { runtime: boolean }) {
  return <span className={runtime ? 'badge ok' : 'badge'}>{runtime ? '⚡ Áp ngay' : '⟳ Cần build'}</span>;
}
