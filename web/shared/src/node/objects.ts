// Kho đối tượng trên đĩa (MOD-WEB-17, SCH-WEB-08; ADR-029): mọi khoá đi qua đây, kiểm tiền tố, không cho '..'.
// Bố trí: <root>/private/{data,builds,cache,upgrades,exports,…}, <root>/public/{engine,play}. T-0073.
import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile, cp } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import type { Readable } from 'node:stream';
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import { createHash } from 'node:crypto';

export class ObjectKeyError extends Error {}

const KEY = /^(private|public)\/[A-Za-z0-9._@-]+(\/[A-Za-z0-9._@-]+)*\/?$/;

export class ObjectStore {
  constructor(readonly root: string) {}

  /** Đường dẫn tuyệt đối của khoá; ném lỗi khi khoá sai dạng hoặc có đoạn '..'. */
  path(key: string): string {
    if (!KEY.test(key) || key.split('/').some((s) => s === '..' || s === '.'))
      throw new ObjectKeyError(`khoá sai: ${key}`);
    const p = join(this.root, ...key.split('/').filter(Boolean));
    if (!p.startsWith(this.root + sep) && p !== this.root) throw new ObjectKeyError(`khoá thoát gốc: ${key}`);
    return p;
  }

  async put(key: string, body: Uint8Array | string): Promise<void> {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    const tmp = `${p}.tmp-${process.pid}`;
    await writeFile(tmp, body);
    await rename(tmp, p);
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.path(key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }

  async size(key: string): Promise<number | null> {
    try {
      const s = await stat(this.path(key));
      return s.isFile() ? s.size : null;
    } catch {
      return null;
    }
  }

  stream(key: string): Readable {
    return createReadStream(this.path(key));
  }

  /** Chép cả thư mục cục bộ lên khoá (thư mục). Trả tổng byte. */
  async putDir(key: string, localDir: string): Promise<number> {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await rm(p, { recursive: true, force: true });
    await cp(localDir, p, { recursive: true });
    return dirBytes(p);
  }

  async getDir(key: string, localDir: string): Promise<boolean> {
    const p = this.path(key);
    try {
      await stat(p);
    } catch {
      return false;
    }
    await cp(p, localDir, { recursive: true });
    return true;
  }

  /** Mọi tệp dưới khoá thư mục, đường dẫn tương đối '/' (sắp xếp; rỗng nếu không có). W4 export/kho asset. */
  async files(key: string): Promise<string[]> {
    const out: string[] = [];
    const walk = async (abs: string, rel: string): Promise<void> => {
      let names: string[];
      try {
        names = (await readdir(abs)).sort();
      } catch {
        return;
      }
      for (const n of names) {
        const a = join(abs, n);
        const r = rel ? `${rel}/${n}` : n;
        if ((await stat(a)).isDirectory()) await walk(a, r);
        else out.push(r);
      }
    };
    await walk(this.path(key), '');
    return out;
  }

  /** Tên con trực tiếp của khoá thư mục (rỗng nếu không có). */
  async list(key: string): Promise<string[]> {
    try {
      return (await readdir(this.path(key))).sort();
    } catch {
      return [];
    }
  }

  async remove(key: string): Promise<void> {
    await rm(this.path(key), { recursive: true, force: true });
  }

  async bytes(key: string): Promise<number> {
    try {
      return await dirBytes(this.path(key));
    } catch {
      return 0;
    }
  }

  /** Ảnh chụp dữ liệu game theo nội dung: private/data/<sha256>.json.zst (IF-WEB-04 snapshotRef). */
  async putSnapshot(data: unknown): Promise<string> {
    const json = JSON.stringify(data);
    const key = `private/data/${createHash('sha256').update(json).digest('hex')}.json.zst`;
    if ((await this.size(key)) === null) await this.put(key, zstdCompressSync(Buffer.from(json)));
    return key;
  }

  async getSnapshot(key: string): Promise<unknown> {
    const b = await this.get(key);
    if (!b) throw new ObjectKeyError(`không có snapshot ${key}`);
    return JSON.parse(zstdDecompressSync(b).toString('utf8')) as unknown;
  }
}

async function dirBytes(p: string): Promise<number> {
  const s = await stat(p);
  if (s.isFile()) return s.size;
  let n = 0;
  for (const e of await readdir(p, { withFileTypes: true })) n += await dirBytes(join(p, e.name));
  return n;
}
