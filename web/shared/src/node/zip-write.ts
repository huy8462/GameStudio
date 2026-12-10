// Ghi zip (deflate, không zip64) cho job export (FR-WEB-34, PSC-WEB-10). Đọc lại bằng readZip của engine import
// (engine/cli/src/import/zip.ts): tên tương đối '/', CRC-32, phương thức 8. T-0092.
import { crc32, deflateRawSync } from 'node:zlib';

export interface ZipInput {
  path: string;
  body: Buffer;
}

const SAFE = /^(?!\/)(?!.*(^|\/)\.\.?(\/|$))[^\\:\0]+$/;

export function writeZip(files: readonly ZipInput[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    if (!SAFE.test(f.path)) throw new Error(`tên tệp zip không an toàn: ${f.path}`);
    const name = Buffer.from(f.path, 'utf8');
    const data = deflateRawSync(f.body);
    const crc = crc32(f.body) >>> 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6); // UTF-8
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(0x21, 10); // 1980-01-01 00:00 (tất định)
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt32LE(f.body.length, 22);
    lh.writeUInt16LE(name.length, 26);
    lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(0x21, 12);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt32LE(f.body.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, data);
    centrals.push(ch, name);
    offset += 30 + name.length + data.length;
    if (offset > 0xfffffff0) throw new Error('gói quá 4 GB (zip64 chưa hỗ trợ)');
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
