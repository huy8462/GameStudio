// TST-GEN-01 / TC-GEN-01: mọi tệp mẫu games/_template/data hợp lệ; schema bắt lỗi đúng chỗ (SCH-GEN-01, 02, 03).
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { applyPatch } from './patch.js';
import type { Json } from './pointer.js';
import { SCHEMA_KINDS, validate, type SchemaKind } from './validate.js';

const load = (k: SchemaKind): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`../../../games/_template/data/${k}.json`, import.meta.url), 'utf8')) as Record<
    string,
    unknown
  >;

const errPaths = (k: SchemaKind, data: unknown): string[] =>
  validate(k, data).map((e) => `${e.instancePath} ${e.keyword}`);

describe('mẫu games/_template/data (TC-GEN-01)', () => {
  it.each(SCHEMA_KINDS.filter((k) => !['animal', 'interaction', 'dialogue', 'npc'].includes(k)).map((k) => [k]))(
    '%s.json hợp lệ',
    (k) => {
      expect(validate(k, load(k))).toEqual([]);
    },
  );

  it('npc/1 (T-0057, FR-CHR-13, 21): NPC có lịch trình hợp lệ; hành vi lạ → lỗi', () => {
    const ongBa = {
      id: 'ong-ba',
      name: 'Ông Ba',
      model: 'asset:nong-dan@3',
      home: [2, 3],
      dialogue: 'ong-ba',
      schedule: [
        { from: 6, to: 11, behavior: 'goto', target: [20, -10], clip: 'talk' },
        { from: 11, to: 18, behavior: 'wander', radiusM: 8 },
        { from: 18, to: 6, behavior: 'idle' },
      ],
    };
    expect(validate('npc', ongBa)).toEqual([]);
    expect(validate('npc', { ...ongBa, schedule: [{ from: 1, to: 2, behavior: 'bay' }] }).length).toBeGreaterThan(0);
  });

  it('interaction/1 (T-0054, FR-RTM-19): nhặt lúa có điều kiện và hiệu ứng; thiếu tham số hành động → lỗi', () => {
    const lua = {
      id: 'bo-lua-1',
      label: 'Nhặt bó lúa',
      position: [12, 0, -4],
      radiusM: 2,
      condition: "quest.gat_lua.state == 'dang_lam'",
      once: true,
      action: { kind: 'pick_item', item: 'lua', count: 1 },
      effects: [{ op: 'add_counter', target: 'lua', value: 1 }],
    };
    expect(validate('interaction', lua)).toEqual([]);
    expect(validate('interaction', { ...lua, action: { kind: 'pick_item' } }).length).toBeGreaterThan(0);
    const { position: _p, ...noPos } = lua;
    expect(validate('interaction', noPos).length).toBeGreaterThan(0); // cần position hoặc attachTo
    expect(validate('interaction', { ...noPos, attachTo: 'ong-ba' })).toEqual([]);
  });

  it('animal/1 (T-0047, AC-05-02): chó vàng bằng JSON hợp lệ; họ sai → lỗi', () => {
    const cho = {
      id: 'cho-vang',
      species: 'Chó vàng',
      family: 'thu4_nho',
      model: 'asset:cho-vang@1',
      colors: { than: '#c8962e' },
      speed: { walk: 1.2, run: 4 },
      behavior: 'graph:wander',
      spawn: { count: 3, around: [0, 0], radiusM: 20 },
    };
    expect(validate('animal', cho)).toEqual([]);
    expect(validate('animal', { ...cho, family: 'ca_sau' }).length).toBeGreaterThan(0);
  });
});

describe('game/1', () => {
  it('id slug, tính năng mặc định tắt, dialogueMode trong enum', () => {
    const g = load('game');
    expect(errPaths('game', { ...g, id: 'Có Dấu' })).toContain('/id pattern');
    const f = g['features'] as Record<string, unknown>;
    expect(errPaths('game', { ...g, features: { ...f, dialogueMode: 'llm' } })).toContain(
      '/features/dialogueMode enum',
    );
    expect(errPaths('game', { ...g, features: { ...f, combat: {} } })).toContain('/features/combat required');
    expect(errPaths('game', { ...g, seed: -1 })).toContain('/seed minimum');
  });
});

describe('world/1', () => {
  it('source real/mixed bắt buộc origin, bbox; procedural bắt buộc procedural', () => {
    const w = load('world');
    expect(errPaths('world', { ...w, source: 'real' })).toEqual(expect.arrayContaining(['/ required']));
    const { procedural: _p, ...noProc } = w;
    expect(errPaths('world', noProc)).toContain('/ required');
    expect(
      validate('world', {
        ...w,
        source: 'real',
        origin: { lat: 21, lon: 105.6 },
        bbox: { south: 21, west: 105.6, north: 21.01, east: 105.61 },
      }),
    ).toEqual([]);
  });
  it('đa giác ≥ 3 đỉnh, ≥ 1 zone, ≥ 1 mốc thời điểm, assetRef đúng mẫu', () => {
    const w = load('world');
    expect(
      errPaths('world', {
        ...w,
        playArea: [
          [0, 0],
          [1, 1],
        ],
      }),
    ).toContain('/playArea minItems');
    expect(errPaths('world', { ...w, zones: [] })).toContain('/zones minItems');
    expect(errPaths('world', { ...w, timeOfDay: [] })).toContain('/timeOfDay minItems');
    const placed = [{ id: 'cay', assetId: 'cay-tre', position: [0, 0, 0] }];
    expect(errPaths('world', { ...w, placedObjects: placed })).toContain('/placedObjects/0/assetId pattern');
  });
});

describe('palette/1', () => {
  it('8–16 màu, hex 6 chữ số, vai trò trong enum', () => {
    const p = load('palette');
    const colors = p['colors'] as Record<string, unknown>[];
    expect(errPaths('palette', { ...p, colors: colors.slice(0, 7) })).toContain('/colors minItems');
    expect(errPaths('palette', { ...p, colors: [{ ...colors[0], hex: '#fff' }, ...colors.slice(1)] })).toContain(
      '/colors/0/hex pattern',
    );
    expect(errPaths('palette', { ...p, colors: [{ ...colors[0], role: 'chu' }, ...colors.slice(1)] })).toContain(
      '/colors/0/role enum',
    );
  });
});

describe('applyPatch kèm kiểm schema', () => {
  it('sửa hợp lệ → ok; sửa phá schema → lỗi schema, tài liệu không đổi', () => {
    const doc = { 'world.json': load('world'), 'game.json': load('game') } as Json;
    const good = applyPatch(doc, [{ op: 'replace', path: '/world.json/seed', value: 42 }], { validate: true });
    expect(good).toMatchObject({ ok: true, value: { touchedFiles: ['world.json'] } });
    const bad = applyPatch(doc, [{ op: 'replace', path: '/game.json/camera/mode', value: 'top_down' }], {
      validate: true,
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok && bad.error.code === 'schema') expect(Object.keys(bad.error.errors)).toEqual(['game.json']);
  });
});
