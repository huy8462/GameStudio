// Ước lượng ngân sách khi lưu (FR-WEB-28 cảnh báo, FR-CHR-43 thanh ngân sách nhân vật; ERR-CHR-05). Thuần, dùng chung
// api và SPA. Chỉ đếm từ dữ liệu (không cần build): người (npc.count), thú (spawn.count), vật đặt. T-0082.

export interface BudgetWarning {
  id: 'skinnedHumans' | 'skinnedAnimals' | 'placedObjects';
  value: number;
  limit: number;
  level: 'warn' | 'fail';
}

export interface CharacterUsage {
  humans: number;
  animals: number;
  limitHumans: number;
  limitAnimals: number;
}

/** Giới hạn vật đặt tay mỗi game ở tier Vừa (đề xuất CR-15; draw call do placement gộp instancing). */
export const PLACED_OBJECTS_VUA = 400;

const obj = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

export function characterUsage(data: Readonly<Record<string, unknown>>, tier = 'vua'): CharacterUsage {
  let humans = 0;
  let animals = 0;
  for (const [f, v] of Object.entries(data)) {
    if (f.startsWith('entities/npc/')) humans += Number(obj(v)['count'] ?? 1) || 1;
    if (f.startsWith('entities/animals/')) {
      const a = obj(v);
      if (a['family'] === 'nguoi') humans += Number(obj(a['spawn'])['count'] ?? 0) || 0;
      else animals += Number(obj(a['spawn'])['count'] ?? 0) || 0;
    }
  }
  const t = obj(obj(obj(data['budgets.json'])['tiers'])[tier]);
  return {
    humans,
    animals,
    limitHumans: Number(t['skinnedHumans'] ?? 20),
    limitAnimals: Number(t['skinnedAnimals'] ?? 30),
  };
}

export function estimateBudget(data: Readonly<Record<string, unknown>>, tier = 'vua'): BudgetWarning[] {
  const c = characterUsage(data, tier);
  const placed = (obj(data['world.json'])['placedObjects'] as unknown[] | undefined)?.length ?? 0;
  const rows: [BudgetWarning['id'], number, number][] = [
    ['skinnedHumans', c.humans, c.limitHumans],
    ['skinnedAnimals', c.animals, c.limitAnimals],
    ['placedObjects', placed, PLACED_OBJECTS_VUA],
  ];
  const out: BudgetWarning[] = [];
  for (const [id, value, limit] of rows) {
    if (limit <= 0) continue;
    const r = value / limit;
    if (r > 1) out.push({ id, value, limit, level: 'fail' });
    else if (r > 0.9) out.push({ id, value, limit, level: 'warn' });
  }
  return out;
}
