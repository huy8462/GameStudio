// Khối "Chiến đấu" của SCR-CHR-01/02 (FR-CBT-28; DTO-CBT-02, SCH-CBT-02; MOD-CBT-19 combat-fields). T-0086.
import { BALANCE_COLUMNS, COLUMN_LIMITS, ptr } from '@gamestudio/web-shared';

import { NumField } from './fields.js';
import { useEditorCtx } from './use-editor.js';

const LABEL: Record<(typeof BALANCE_COLUMNS)[number], string> = {
  hp: 'Máu',
  atk: 'Công',
  def: 'Thủ',
  range: 'Tầm (m)',
  attackInterval: 'Nhịp đánh (s)',
  moveSpeedCombat: 'Tốc chạy (m/s)',
  regenPerS: 'Hồi máu/s',
  fleeHpRatio: 'Bỏ chạy khi máu <',
};

export function CombatFields({ file }: { file: string }) {
  const { core, s } = useEditorCtx();
  const e = s.doc[file] as { combat?: Record<string, number>; invulnerable?: boolean } | undefined;
  if (!e) return null;
  const set = (k: string, v: number | undefined) => {
    const c = Object.fromEntries(Object.entries({ ...(e.combat ?? {}), [k]: v }).filter(([, x]) => x !== undefined));
    core.apply([{ op: 'add', path: ptr(file, 'combat'), value: c }], `Chỉ số ${k}`);
  };
  return (
    <fieldset className="combat">
      <legend>Chiến đấu</legend>
      <label>
        <input
          type="checkbox"
          checked={e.invulnerable === true}
          onChange={(x) =>
            core.apply([{ op: 'add', path: ptr(file, 'invulnerable'), value: x.target.checked }], 'Bất tử')
          }
        />{' '}
        Bất tử
      </label>
      <div className="row wrap">
        {BALANCE_COLUMNS.map((c) => (
          <NumField
            key={c}
            label={LABEL[c]}
            value={e.combat?.[c]}
            min={COLUMN_LIMITS[c][0]}
            max={COLUMN_LIMITS[c][1]}
            onCommit={(v) => set(c, v)}
          />
        ))}
      </div>
    </fieldset>
  );
}
