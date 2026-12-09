// T-0073: kho đối tượng kiểm khoá, ghi/đọc, snapshot theo nội dung (MOD-WEB-17, SCH-WEB-08).
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ObjectKeyError, ObjectStore } from './objects.js';

const store = () => new ObjectStore(mkdtempSync(join(tmpdir(), 'gs-obj-')));

describe('ObjectStore', () => {
  it('từ chối khoá sai tiền tố hoặc có ..', () => {
    const s = store();
    for (const k of ['etc/passwd', 'private/../x', 'private/a/../../b', '/private/a', 'private/a b', 'public/./a'])
      expect(() => s.path(k), k).toThrow(ObjectKeyError);
    expect(s.path('private/builds/g/1/a.json')).toContain('builds');
  });

  it('ghi, đọc, kích thước, xoá', async () => {
    const s = store();
    await s.put('private/x/a.txt', 'xin chào');
    expect((await s.get('private/x/a.txt'))?.toString()).toBe('xin chào');
    expect(await s.size('private/x/a.txt')).toBe(Buffer.byteLength('xin chào'));
    expect(await s.get('private/x/b.txt')).toBeNull();
    await s.remove('private/x');
    expect(await s.size('private/x/a.txt')).toBeNull();
  });

  it('snapshot theo nội dung: cùng dữ liệu cùng khoá', async () => {
    const s = store();
    const a = await s.putSnapshot({ 'game.json': { id: 'g' } });
    const b = await s.putSnapshot({ 'game.json': { id: 'g' } });
    expect(a).toBe(b);
    expect(a).toMatch(/^private\/data\/[0-9a-f]{64}\.json\.zst$/);
    expect(await s.getSnapshot(a)).toEqual({ 'game.json': { id: 'g' } });
  });

  it('putDir/getDir và tổng byte', async () => {
    const s = store();
    const src = mkdtempSync(join(tmpdir(), 'gs-src-'));
    mkdirSync(join(src, 'z'));
    writeFileSync(join(src, 'z', 'a.bin'), Buffer.alloc(10));
    writeFileSync(join(src, 'm.json'), '{}');
    expect(await s.putDir('private/builds/g/b1', src)).toBe(12);
    const out = mkdtempSync(join(tmpdir(), 'gs-out-'));
    expect(await s.getDir('private/builds/g/b1', out)).toBe(true);
    expect(await s.bytes('private/builds/g')).toBe(12);
  });
});
