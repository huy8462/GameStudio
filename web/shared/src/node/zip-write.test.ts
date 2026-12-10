// T-0092: zip ghi được đọc lại bằng zlib (CRC, deflate), chặn tên không an toàn.
import { inflateRawSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { writeZip } from './zip-write.js';

describe('writeZip', () => {
  it('tệp đọc lại đúng nội dung, tất định', () => {
    const z = writeZip([
      { path: 'b/x.json', body: Buffer.from('{"a":1}') },
      { path: 'a.txt', body: Buffer.from('xin chào') },
    ]);
    expect(
      writeZip([
        { path: 'a.txt', body: Buffer.from('xin chào') },
        { path: 'b/x.json', body: Buffer.from('{"a":1}') },
      ]).equals(z),
    ).toBe(true);
    const nlen = z.readUInt16LE(26);
    const csize = z.readUInt32LE(18);
    expect(z.toString('utf8', 30, 30 + nlen)).toBe('a.txt');
    expect(inflateRawSync(z.subarray(30 + nlen, 30 + nlen + csize)).toString('utf8')).toBe('xin chào');
  });
  it('chặn ../, tuyệt đối', () => {
    for (const p of ['../x', '/x', 'a/../b', 'a\\b', 'C:x'])
      expect(() => writeZip([{ path: p, body: Buffer.from('') }])).toThrow();
  });
});
