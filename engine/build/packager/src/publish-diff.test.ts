// T-0032: diffPublish theo (tệp, đối tượng) (ALG-CLI-08, CFG-CLI-02).
import { describe, expect, it } from 'vitest';

import { diffPublish, objectsOf } from './publish-diff.js';

describe('diffPublish', () => {
  it('thêm, sửa, xoá đối tượng có id; phần còn lại của tệp là objectId rỗng', () => {
    const a = {
      'world.json': {
        seed: 1,
        zones: [
          { id: 'z1', p: 1 },
          { id: 'z2', p: 2 },
        ],
      },
      'cu.json': { x: 1 },
    };
    const b = {
      'world.json': {
        seed: 2,
        zones: [
          { id: 'z1', p: 9 },
          { id: 'z3', p: 3 },
        ],
      },
      'moi.json': { y: 1 },
    };
    expect(diffPublish(a, b).changes).toEqual([
      { kind: 'xoa', file: 'cu.json', objectId: '', fields: [] },
      { kind: 'them', file: 'moi.json', objectId: '', fields: [] },
      { kind: 'sua', file: 'world.json', objectId: '', fields: ['seed'] },
      { kind: 'sua', file: 'world.json', objectId: 'zones/z1', fields: ['p'] },
      { kind: 'xoa', file: 'world.json', objectId: 'zones/z2', fields: [] },
      { kind: 'them', file: 'world.json', objectId: 'zones/z3', fields: [] },
    ]);
  });

  it('giới hạn số mục và đếm phần dư; mảng không có id là trường thường', () => {
    const many = (n: number) => ({
      'npc.json': { list: Array.from({ length: n }, (_, i) => ({ id: `n${i}`, v: n })) },
    });
    const r = diffPublish(many(5), many(6), 3);
    expect(r.changes).toHaveLength(3);
    expect(r.more).toBe(3);
    expect([...objectsOf({ tags: ['a', 'b'] }).keys()]).toEqual(['']);
  });
});
