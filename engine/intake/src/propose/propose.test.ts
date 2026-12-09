// T-0081 (TC-INT đề xuất; FR-INT-23…26, 33; AC-08-03 phần thư viện): kiểm op, phụ thuộc, thay đổi lớn, áp một phần.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ImpactResult } from '@gamestudio/schema';
import { describe, expect, it } from 'vitest';

import { applyProposal, buildProposal, closure, selectContext, type ProposeOutput } from './index.js';

const TPL = join(import.meta.dirname, '../../../../games/_template/data');
const data: Record<string, unknown> = Object.fromEntries(
  ['game.json', 'world.json', 'budgets.json', 'palette.json'].map((f) => [
    f,
    JSON.parse(readFileSync(join(TPL, f), 'utf8')),
  ]),
);
const imp = (ps: readonly string[]): ImpactResult => ({
  runtimeOnly: ps.every((p) => p.startsWith('/entities~1') || p.startsWith('/dialogue~1')),
  buildSteps: ps.some((p) => p.startsWith('/world.json')) ? ['placement'] : [],
  zones: [],
  estimateMinutes: 0,
  pointersRuntime: [],
  pointersBuild: [],
});
const ga = { id: 'ga', species: 'Gà', family: 'gia_cam', spawn: { count: 5, around: [0, 0], radiusM: 6 } };
const npc = { id: 'ong-lao', name: 'Ông lão', dialogue: 'ong-lao' };
const dlg = {
  id: 'ong-lao',
  npc: 'ong-lao',
  start: [{ node: 'chao' }],
  nodes: { chao: { speaker: 'Ông lão', text: 'Chào cháu.' } },
};

const mk = (out: ProposeOutput, base = 3) =>
  buildProposal({
    id: 'p1',
    gameId: 'g1',
    baseVersion: base,
    request: 'thêm 5 con gà',
    out,
    data,
    impactOf: imp,
    briefVersion: 1,
  });

describe('buildProposal', () => {
  it('op hợp lệ → ChoDuyet, áp nóng; op sai schema/đường dẫn bị loại có lý do', () => {
    const p = mk({
      kind: 'change',
      text: 'ok',
      summary: 'Thêm đàn gà',
      ops: [
        {
          kind: 'them',
          file: 'entities/animals/ga.json',
          label: 'Thêm đàn gà: 5 con',
          patch: [{ op: 'add', path: '/entities~1animals~1ga.json', value: ga }],
        },
        {
          kind: 'them',
          file: 'scripts/x.js',
          label: 'Thêm script',
          patch: [{ op: 'add', path: '/scripts~1x.js', value: 'x' }],
        },
        {
          kind: 'sua',
          file: 'entities/animals/ga.json',
          label: 'Gà bay',
          patch: [{ op: 'add', path: '/entities~1animals~1ga.json/canFly', value: true }],
        },
      ],
    });
    expect(p.status).toBe('ChoDuyet');
    expect(p.ops.map((o) => o.label)).toEqual(['Thêm đàn gà: 5 con']);
    expect(p.ops[0]?.impact.runtimeOnly).toBe(true);
    expect(p.rejectedOps.map((r) => r.reason)).toEqual(['path', 'schema']);
    expect(p.major).toBe(false);
  });

  it('phụ thuộc: thoại trỏ NPC mới → phụ thuộc op thêm NPC (và ngược lại); chọn con kéo theo cha', () => {
    const p = mk({
      kind: 'change',
      text: 'ok',
      ops: [
        {
          kind: 'them',
          file: 'entities/npc/ong-lao.json',
          label: 'Thêm Ông lão',
          patch: [{ op: 'add', path: '/entities~1npc~1ong-lao.json', value: npc }],
        },
        {
          kind: 'them',
          file: 'dialogue/ong-lao.json',
          label: 'Thêm thoại Ông lão',
          patch: [{ op: 'add', path: '/dialogue~1ong-lao.json', value: dlg }],
        },
      ],
    });
    expect(p.ops).toHaveLength(2);
    expect(p.ops[1]?.dependsOn).toEqual(['op1']);
    expect(p.ops[0]?.dependsOn).toEqual(['op2']);
    expect(closure(p, ['op2'])).toEqual(['op1', 'op2']);
  });

  it('thiếu tham chiếu không op nào tạo → loại "ref"', () => {
    const p = mk({
      kind: 'change',
      text: 'x',
      ops: [
        {
          kind: 'them',
          file: 'dialogue/x.json',
          label: 'Thoại',
          patch: [{ op: 'add', path: '/dialogue~1x.json', value: { ...dlg, id: 'x', npc: 'khong-co' } }],
        },
      ],
    });
    expect(p.ops).toHaveLength(0);
    expect(p.rejectedOps[0]?.reason).toBe('ref');
  });

  it('FR-INT-26/33: đổi tính năng → thay đổi lớn; briefChanges → briefUpdate từ v1', () => {
    const p = mk({
      kind: 'change',
      text: 'x',
      ops: [
        {
          kind: 'sua',
          file: 'game.json',
          label: 'Bật săn bắt',
          patch: [{ op: 'replace', path: '/game.json/features/hunting', value: { enabled: true } }],
        },
      ],
      briefChanges: [{ field: 'features.hunting', old: false, new: true }],
    });
    expect(p.ops).toHaveLength(1);
    expect(p.major).toBe(true);
    expect(p.briefUpdate).toEqual({
      fromVersion: 1,
      changes: [{ field: 'features.hunting', old: false, new: true }],
      major: true,
    });
  });
});

describe('applyProposal', () => {
  const p = mk({
    kind: 'change',
    text: 'ok',
    ops: [
      {
        kind: 'them',
        file: 'entities/animals/ga.json',
        label: 'Gà',
        patch: [{ op: 'add', path: '/entities~1animals~1ga.json', value: ga }],
      },
      {
        kind: 'them',
        file: 'entities/npc/ong-lao.json',
        label: 'Ông lão',
        patch: [{ op: 'add', path: '/entities~1npc~1ong-lao.json', value: npc }],
      },
      {
        kind: 'them',
        file: 'dialogue/ong-lao.json',
        label: 'Thoại',
        patch: [{ op: 'add', path: '/dialogue~1ong-lao.json', value: dlg }],
      },
    ],
  });

  it('AC-08-03: chưa duyệt thì dữ liệu không đổi; duyệt hết → DaDuyet', () => {
    expect('entities/animals/ga.json' in data).toBe(false);
    const r = applyProposal(p, 'all', data, 3);
    expect(r.ok && r.value.status).toBe('DaDuyet');
    expect(r.ok && 'entities/animals/ga.json' in r.value.doc).toBe(true);
  });

  it('duyệt một phần + kéo op phụ thuộc; baseVersion cũ → ERR-INT-07; đã quyết → decided', () => {
    const r = applyProposal(p, ['op3'], data, 3);
    expect(r.ok && r.value).toMatchObject({ status: 'DuyetMotPhan', appliedOps: ['op2', 'op3'], pulledIn: ['op2'] });
    expect(applyProposal(p, 'all', data, 4)).toEqual({ ok: false, error: { code: 'ERR-INT-07', latestVersion: 4 } });
    expect(applyProposal({ ...p, status: 'DaBo' }, 'all', data, 3).ok).toBe(false);
  });
});

describe('selectContext', () => {
  it('có chỉ mục, game.json, world rút gọn; tệp khớp từ khoá không dấu; cắt theo giới hạn', () => {
    const d2 = { ...data, 'entities/animals/ga.json': ga, 'entities/npc/ong-lao.json': npc };
    const c = selectContext(d2, 'cho con GÀ ăn');
    expect(c).toContain('## entities/animals/ga.json');
    expect(c).not.toContain('## entities/npc/ong-lao.json');
    expect(c).toContain('entities/npc/ong-lao.json · ong-lao · Ông lão');
    expect(selectContext(d2, 'gà', 200).length).toBeLessThanOrEqual(200);
  });
});
