// Bảng cân bằng SCR-CBT-02 (FR-CBT-28; DTO-CBT-04 CSV SCH-CBT-04; MOD-CBT-18 rút gọn): dòng thực thể npc/animal với khối
// combat (DTO-CBT-02), xuất/nhập CSV, thử đòn theo công thức đã chốt max(1, atk + weapon − def). T-0086.
export const BALANCE_COLUMNS = [
  'hp',
  'atk',
  'def',
  'range',
  'attackInterval',
  'moveSpeedCombat',
  'regenPerS',
  'fleeHpRatio',
] as const;
export type BalanceColumn = (typeof BALANCE_COLUMNS)[number];

export const COLUMN_LIMITS: Record<BalanceColumn, [number, number]> = {
  hp: [1, 10000],
  atk: [0, 1000],
  def: [0, 1000],
  range: [0.3, 60],
  attackInterval: [0.1, 10],
  moveSpeedCombat: [0, 15],
  regenPerS: [0, 100],
  fleeHpRatio: [0, 1],
};

export interface BalanceRow {
  kind: 'npc' | 'animal';
  id: string;
  file: string;
  name: string;
  invulnerable: boolean;
  values: Partial<Record<BalanceColumn, number>>;
}

const HEADER = ['kind', 'id', ...BALANCE_COLUMNS, 'invulnerable'];

export function rowsOf(data: Readonly<Record<string, unknown>>): BalanceRow[] {
  const out: BalanceRow[] = [];
  for (const [file, v] of Object.entries(data).sort(([a], [b]) => a.localeCompare(b))) {
    const kind = file.startsWith('entities/npc/') ? 'npc' : file.startsWith('entities/animals/') ? 'animal' : null;
    if (!kind) continue;
    const e = v as {
      id?: string;
      name?: string;
      species?: string;
      combat?: Record<string, number>;
      invulnerable?: boolean;
    };
    const values: BalanceRow['values'] = {};
    for (const c of BALANCE_COLUMNS) if (typeof e.combat?.[c] === 'number') values[c] = e.combat[c];
    out.push({
      kind,
      id: e.id ?? file,
      file,
      name: e.name ?? e.species ?? e.id ?? file,
      invulnerable: e.invulnerable === true,
      values,
    });
  }
  return out;
}

export function checkCell(c: BalanceColumn, v: number): string | null {
  const [lo, hi] = COLUMN_LIMITS[c];
  return Number.isFinite(v) && v >= lo && v <= hi ? null : `${c} phải trong ${lo}–${hi}`;
}

/** Ô bắt đầu bằng = + - @ bị đổi thành chuỗi có nháy đơn trước (chống chèn công thức, như CSV kiểm toán W2). */
const cell = (s: string): string => (/^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s);

export function toCsv(rows: readonly BalanceRow[]): string {
  const lines = rows.map((r) =>
    [
      r.kind,
      cell(r.id),
      ...BALANCE_COLUMNS.map((c) => (r.values[c] ?? '').toString()),
      r.invulnerable ? '1' : '0',
    ].join(','),
  );
  return [HEADER.join(','), ...lines].join('\n');
}

export interface CsvParse {
  rows: { kind: string; id: string; values: Partial<Record<BalanceColumn, number>>; invulnerable: boolean }[];
  errors: { line: number; message: string }[];
}

export function parseCsv(text: string): CsvParse {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '');
  const out: CsvParse = { rows: [], errors: [] };
  if (lines[0]?.split(',').join(',') !== HEADER.join(',')) {
    out.errors.push({ line: 1, message: `dòng đầu phải là ${HEADER.join(',')}` });
    return out;
  }
  lines.slice(1).forEach((l, i) => {
    const f = l.split(',');
    const kind = f[0] ?? '';
    const id = f[1] ?? '';
    if (kind !== 'npc' && kind !== 'animal')
      return void out.errors.push({ line: i + 2, message: `kind "${kind}" không hợp lệ` });
    const values: Partial<Record<BalanceColumn, number>> = {};
    for (const [j, c] of BALANCE_COLUMNS.entries()) {
      const raw = (f[j + 2] ?? '').trim();
      if (raw === '') continue;
      const v = Number(raw);
      const e = checkCell(c, v);
      if (e) return void out.errors.push({ line: i + 2, message: e });
      values[c] = v;
    }
    out.rows.push({ kind, id, values, invulnerable: (f[2 + BALANCE_COLUMNS.length] ?? '0').trim() === '1' });
  });
  return out;
}

/** SRS-06 v1.1 mục 2.1: sát thương mỗi đòn và số đòn để hạ mục tiêu. */
export function simulateHit(atk: number, weapon: number, def: number, hp: number): { dmg: number; hits: number } {
  const dmg = Math.max(1, atk + weapon - def);
  return { dmg, hits: Math.ceil(hp / dmg) };
}
