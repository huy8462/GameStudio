// T-0056 (TC-DLG, AC-07-01): cây 3 nhánh hợp lệ không báo lỗi; mỗi loại lỗi của PSC-DLG-01 được bắt.
import { describe, expect, it } from 'vitest';

import { checkDialogue, itemsOf, stateSpec, type Dialogue } from './check.js';

const STATE = { gat_lua: 'chua_nhan', lua: 0, da_gap: false };

const ongBa: Dialogue = {
  id: 'ong-ba',
  npc: 'ong-ba',
  start: [
    { node: 'xong', if: "quest.gat_lua.state == 'xong'", priority: 2 },
    { node: 'chao', priority: 0 },
  ],
  nodes: {
    chao: {
      speaker: 'Ông Ba',
      text: 'Chào cháu!',
      choices: [
        {
          text: 'Cháu giúp gì được ạ?',
          if: "quest.gat_lua.state == 'chua_nhan'",
          next: 'nho',
          do: [{ op: 'set_flag', target: 'da_gap' }],
        },
        { text: 'Lúa đây ạ.', if: 'item.bo_lua >= 3', next: 'cam_on' },
        { text: 'Cháu đi đây.', next: 'end' },
      ],
    },
    nho: {
      speaker: 'Ông Ba',
      text: 'Gặt giúp ông 3 bó lúa nhé.',
      next: 'end',
      do: [{ op: 'quest_start', target: 'gat_lua' }],
    },
    cam_on: {
      speaker: 'Ông Ba',
      text: 'Cảm ơn cháu.',
      next: 'end',
      do: [
        { op: 'take_item', target: 'bo_lua', value: 3 },
        { op: 'quest_complete', target: 'gat_lua' },
      ],
    },
    xong: { speaker: 'Ông Ba', text: 'Lúa đã vào kho rồi.', next: 'end' },
  },
  barks: [{ text: 'Trời nắng quá!', if: 'hour >= 11 && hour <= 14' }],
};

describe('dialogue.check (PSC-DLG-01)', () => {
  it('cây 3 nhánh hợp lệ: không lỗi; vật phẩm khai báo ngầm', () => {
    expect(itemsOf([ongBa])).toEqual(['bo_lua']);
    const spec = stateSpec(STATE, itemsOf([ongBa]));
    expect(Object.keys(spec.idents)).toEqual([
      'flag.da_gap',
      'quest.gat_lua.state',
      'counter.lua',
      'item.bo_lua',
      'hour',
    ]);
    expect(checkDialogue(ongBa, spec, 'static')).toEqual([]);
  });

  it('bắt nút không tới được, nhánh cụt, nút thiếu, biểu thức lỗi/luôn sai, biến lạ, thiếu câu dự phòng', () => {
    const bad: Dialogue = {
      ...ongBa,
      start: [{ node: 'chao', if: '1 > 2' }, { node: 'khong-co' }],
      nodes: {
        ...ongBa.nodes,
        chao: { speaker: 'Ông Ba', text: 'Chào', choices: [{ text: 'A', if: 'flag.khong_co', next: 'nho' }] },
        nho: { speaker: 'Ông Ba', text: 'x', do: [{ op: 'add_counter', target: 'gao' }] },
        le: { speaker: 'Ông Ba', text: 'nút lẻ', next: 'mat' },
      },
    };
    const codes = checkDialogue(bad, stateSpec(STATE, []), 'hybrid').map((i) => `${i.node}:${i.code}`);
    expect(codes).toEqual(
      expect.arrayContaining([
        'khong-co:missing_node',
        'le:missing_node',
        'le:unreachable',
        'cam_on:unreachable',
        'nho:dead_end',
        'chao:always_false',
        'chao:expr',
        'nho:unknown_ref',
        'fallbackLines:fallback_lines',
      ]),
    );
  });
});
