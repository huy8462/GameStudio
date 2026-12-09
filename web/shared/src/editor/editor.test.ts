// T-0084…T-0086: lõi store editor (FR-WEB-26 hoàn tác, FR-WEB-27 lưu tự động 2 s, PSC-WEB-04 rebase khi 409,
// FR-WEB-17 cần build), hình học vùng (FR-WLD-37), bảng cân bằng (FR-CBT-28), ngân sách (FR-CHR-43, FR-WEB-28).
import { describe, expect, it } from 'vitest';

import { BALANCE_COLUMNS, parseCsv, rowsOf, simulateHit, toCsv } from './balance.js';
import { characterUsage, estimateBudget } from './budget.js';
import { EditorCore, UNDO_LIMIT, type CoreDeps, type SaveResult } from './core.js';
import { area, selfIntersects, spawnFromPolygon } from './geometry.js';
import { firstSchemaError, ptr } from './ops.js';

function harness(init: Record<string, unknown> = { 'game.json': { title: 'A' } }) {
  const timers: (() => void)[] = [];
  const saves: { base: number; ops: unknown[] }[] = [];
  let server = { version: 1, data: structuredClone(init) };
  let fail: { status: number; message: string } | null = null;
  const deps: CoreDeps = {
    save: async (base, ops) => {
      saves.push({ base, ops });
      if (fail) {
        const f = fail;
        fail = null;
        throw Object.assign(new Error(f.message), f);
      }
      return {
        version: base + 1,
        merged: false,
        impact: {
          runtimeOnly: !ops.some((o) => o.path.startsWith('/world.json')),
          pointersBuild: ops.filter((o) => o.path.startsWith('/world.json')).map((o) => o.path),
        },
        warnings: [],
      } satisfies SaveResult;
    },
    load: async () => structuredClone(server),
    setTimer: (fn) => timers.push(fn),
    clearTimer: () => undefined,
    now: () => 0,
  };
  const core = new EditorCore(deps, { version: 1, data: structuredClone(init) });
  return {
    core,
    timers,
    saves,
    setServer: (v: typeof server) => (server = v),
    failNext: (f: typeof fail) => (fail = f),
  };
}
const title = (v: string) => [{ op: 'replace' as const, path: '/game.json/title', value: v }];

describe('EditorCore', () => {
  it('áp cục bộ ngay, hẹn lưu 2 s, gửi một PATCH gộp; hoàn tác/làm lại; giới hạn 100 bước', async () => {
    const h = harness();
    h.core.apply(title('B'), 'Đổi tên');
    h.core.apply(title('C'), 'Đổi tên');
    expect((h.core.s.doc['game.json'] as { title: string }).title).toBe('C');
    expect(h.core.s.saveState).toBe('pending');
    h.timers.at(-1)?.();
    await h.core.flush();
    expect(h.saves).toHaveLength(1);
    expect(h.core.s).toMatchObject({ version: 2, saveState: 'saved' });
    h.core.undoOnce();
    expect((h.core.s.doc['game.json'] as { title: string }).title).toBe('B');
    h.core.redoOnce();
    expect((h.core.s.doc['game.json'] as { title: string }).title).toBe('C');
    for (let i = 0; i < 120; i++) h.core.apply(title(`T${i}`), 'x');
    expect(h.core.s.undo).toHaveLength(UNDO_LIMIT);
  });

  it('409: tải bản mới, áp lại thay đổi rồi lưu tiếp; không áp được → xung đột, giữ bản máy chủ', async () => {
    const h = harness({ 'game.json': { title: 'A', seed: 1 } });
    h.setServer({ version: 5, data: { 'game.json': { title: 'Z', seed: 9 } } });
    h.failNext({ status: 409, message: 'cũ' });
    h.core.apply(title('B'), 'Đổi tên');
    await h.core.flush();
    expect(h.saves.map((s) => s.base)).toEqual([1, 5]);
    expect(h.core.s).toMatchObject({ version: 6, saveState: 'saved' });
    expect(h.core.s.doc['game.json']).toEqual({ title: 'B', seed: 9 });
    h.setServer({ version: 8, data: { 'game.json': { title: 'Q' } } });
    h.failNext({ status: 409, message: 'cũ' });
    h.core.apply([{ op: 'replace', path: '/game.json/seed', value: 3 }], 'Đổi seed');
    await h.core.flush();
    expect(h.core.s.saveState).toBe('conflict');
    expect(h.core.s.doc).toEqual({ 'game.json': { title: 'Q' } });
  });

  it('422 giữ thay đổi chờ lưu và báo lỗi; vật đặt → cần build; chỉ xem không áp', async () => {
    const h = harness({ 'game.json': { title: 'A' }, 'world.json': { placedObjects: [] } });
    h.failNext({ status: 422, message: 'Dữ liệu chưa hợp lệ: game.json/title.' });
    h.core.apply(title(''), 'Xoá tên');
    await h.core.flush();
    expect(h.core.s).toMatchObject({ saveState: 'error', error: 'Dữ liệu chưa hợp lệ: game.json/title.' });
    expect(h.core.s.pending).toHaveLength(1);
    h.core.apply([{ op: 'add', path: '/world.json/placedObjects/-', value: { id: 'g' } }], 'Đặt giếng');
    await h.core.flush();
    expect(h.core.needsBuildOf('world.json')).toBe(true);
    h.core.setReadonly(true);
    h.core.apply(title('X'), 'x');
    expect(h.core.s.pending).toHaveLength(0);
  });

  it('áp nóng: mỗi thao tác cục bộ gọi onRuntimePatch (xem trước ≤ 2 s, FR-CHR-44)', () => {
    const h = harness();
    const got: unknown[] = [];
    h.core.onRuntimePatch = (ops) => got.push(...ops);
    h.core.apply(title('B'), 'x');
    expect(got).toEqual(title('B'));
  });
});

describe('ops, hình học, ngân sách, cân bằng', () => {
  it('ptr thoát "/" trong tên tệp; kiểm schema phía trình duyệt chỉ ra trường', () => {
    expect(ptr('entities/npc/a.json', 'schedule', 0)).toBe('/entities~1npc~1a.json/schedule/0');
    const doc = { 'entities/npc/a.json': { id: 'a', name: 'A' } };
    expect(firstSchemaError(doc, [{ op: 'replace', path: '/entities~1npc~1a.json/name', value: '' }])).toMatch(
      /^entities\/npc\/a.json\/name/,
    );
    expect(firstSchemaError(doc, [{ op: 'replace', path: '/entities~1npc~1a.json/name', value: 'B' }])).toBeNull();
  });

  it('đa giác tự cắt (hình nơ) bị chặn; diện tích; vùng đàn từ đa giác', () => {
    expect(
      selfIntersects([
        [0, 0],
        [10, 10],
        [10, 0],
        [0, 10],
      ]),
    ).toBe(true);
    const sq: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    expect(selfIntersects(sq)).toBe(false);
    expect(area(sq)).toBe(100);
    expect(spawnFromPolygon(sq)).toEqual({ around: [5, 5], radiusM: 6 });
  });

  it('ngân sách nhân vật tier Vừa; vượt → fail', () => {
    const budgets = { tiers: { vua: { skinnedHumans: 20, skinnedAnimals: 30 } } };
    const d = {
      'budgets.json': budgets,
      'entities/npc/a.json': { count: 3 },
      'entities/animals/ga.json': { family: 'gia_cam', spawn: { count: 31 } },
    };
    expect(characterUsage(d)).toEqual({ humans: 3, animals: 31, limitHumans: 20, limitAnimals: 30 });
    expect(estimateBudget(d)).toEqual([{ id: 'skinnedAnimals', value: 31, limit: 30, level: 'fail' }]);
  });

  it('CSV cân bằng: xuất → nhập lại; dòng lỗi liệt kê; thử đòn max(1, atk + weapon − def)', () => {
    const rows = rowsOf({
      'entities/animals/lon.json': { id: 'lon', species: 'Lợn rừng', combat: { hp: 60, atk: 12, def: 3 } },
      'entities/npc/ong.json': { id: 'ong', name: 'Ông', invulnerable: true },
    });
    expect(rows.map((r) => r.name)).toEqual(['Lợn rừng', 'Ông']);
    const csv = toCsv(rows);
    const back = parseCsv(csv);
    expect(back.errors).toEqual([]);
    expect(back.rows[0]).toMatchObject({ kind: 'animal', id: 'lon', values: { hp: 60, atk: 12, def: 3 } });
    expect(back.rows[1]?.invulnerable).toBe(true);
    const bad = parseCsv(`${csv.split('\n')[0]}\nanimal,lon,0${','.repeat(BALANCE_COLUMNS.length - 1)},0\nquai,x`);
    expect(bad.errors.map((e) => e.line)).toEqual([2, 3]);
    expect(simulateHit(10, 5, 8, 60)).toEqual({ dmg: 7, hits: 9 });
    expect(simulateHit(1, 0, 50, 10)).toEqual({ dmg: 1, hits: 10 });
  });
});
