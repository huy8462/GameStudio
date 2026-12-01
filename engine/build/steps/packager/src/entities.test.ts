// T-0054: packager đọc data/entities/interactions/*.json (interaction/1), sắp theo id, báo lỗi schema và id trùng.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { credits, readEntities, usedRefs } from './entities.js';

const dir = mkdtempSync(join(tmpdir(), 'gs-ent-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const put = (rel: string, doc: unknown): string => {
  mkdirSync(join(dir, rel, '..'), { recursive: true });
  writeFileSync(join(dir, rel), JSON.stringify(doc));
  return rel;
};

describe('readEntities (interaction/1)', () => {
  it('sắp theo id, bỏ $schema; sai schema hoặc trùng id → lỗi dữ liệu', () => {
    const a = put('data/entities/interactions/b.json', {
      $schema: 'x',
      id: 'bang-tin',
      label: 'Đọc bảng tin',
      position: [1, 0, 2],
      action: { kind: 'show_info', text: 'Chợ phiên sáng mai.' },
    });
    const b = put('data/entities/interactions/a.json', {
      id: 'ao-ca',
      label: 'Câu cá',
      attachTo: 'ong-ba',
      action: { kind: 'fire_event', event: 'cau_ca' },
    });
    const got = readEntities({ gameDir: dir, files: [a, b, 'data/world.json'] }, 'interactions', 'interaction');
    expect(got.map((x) => x['id'])).toEqual(['ao-ca', 'bang-tin']);
    expect(got[1]).not.toHaveProperty('$schema');
    expect(readEntities({}, 'interactions', 'interaction')).toEqual([]);
    const bad = put('data/entities/interactions/c.json', {
      id: 'x',
      label: 'X',
      position: [0, 0, 0],
      action: { kind: 'pick_item' },
    });
    expect(() => readEntities({ gameDir: dir, files: [bad] }, 'interactions', 'interaction')).toThrow(/sai schema/);
    const dup = put('data/entities/interactions/d.json', {
      id: 'ao-ca',
      label: 'Y',
      position: [0, 0, 0],
      action: { kind: 'fire_event', event: 'e' },
    });
    expect(() => readEntities({ gameDir: dir, files: [b, dup] }, 'interactions', 'interaction')).toThrow(/trùng id/);
  });
});

describe('credits (T-0055)', () => {
  it('ref từ placement.json và animals.json; CC0 có tác giả, generator có họ; thiếu provenance thì bỏ', () => {
    put('z/place/placement/placement.json', { assets: { 'chum-a@1': {}, 'nha-b@2': {} } });
    put('z/anim/animals/animals.json', { animals: [{ model: 'assets/cho-vang@3/lod0.glb' }] });
    put('assets/provenance/chum-a@1.json', {
      type: 'cc0',
      title: 'Chum',
      author: 'Ai đó',
      license: 'CC0-1.0',
      url: 'https://x.test/chum',
    });
    put('assets/provenance/cho-vang@3.json', { type: 'generator', family: 'sinh-vat' });
    const refs = usedRefs([join(dir, 'z/place'), join(dir, 'khong-co')], [join(dir, 'z/anim')]);
    expect(refs.sort()).toEqual(['cho-vang@3', 'chum-a@1', 'nha-b@2']);
    expect(credits(dir, refs)).toEqual([
      { asset: 'cho-vang@3', type: 'generator', family: 'sinh-vat' },
      {
        asset: 'chum-a@1',
        type: 'cc0',
        title: 'Chum',
        author: 'Ai đó',
        license: 'CC0-1.0',
        url: 'https://x.test/chum',
      },
    ]);
    expect(credits(undefined, refs)).toEqual([]);
  });
});
