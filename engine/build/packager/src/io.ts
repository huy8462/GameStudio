// T-0026, T-0031 (MOD-CLI-04 collect.ts; PSC-CLI-02 bước 1, 10): ghi tệp vào gói và đọc độ cao điểm spawn.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { type FileRef, fileRef } from './manifest.js';

const round = (v: number): number => Math.round(v * 1000) / 1000;

/** Ghi tệp vào gói và trả FileRef (đường dẫn tương đối manifest). */
export function put(outDir: string, rel: string, buf: Buffer): FileRef {
  const dst = join(outDir, rel);
  mkdirSync(dirname(dst), { recursive: true });
  writeFileSync(dst, buf);
  return fileRef(rel, buf);
}

/** Độ cao heightfield (hf/ của terrain.erode) tại (x, z); không có dữ liệu → 0. */
export function spawnHeight(heightDir: string | undefined, x: number, z: number): number {
  if (!heightDir || !existsSync(join(heightDir, 'height.meta.json'))) return 0;
  const meta = JSON.parse(readFileSync(join(heightDir, 'height.meta.json'), 'utf8')) as {
    width: number;
    height: number;
    cellM: number;
    originLocal: [number, number];
  };
  const col = Math.min(meta.width - 1, Math.max(0, Math.round((x - meta.originLocal[0]) / meta.cellM)));
  const row = Math.min(meta.height - 1, Math.max(0, Math.round((z - meta.originLocal[1]) / meta.cellM)));
  const buf = readFileSync(join(heightDir, 'height.r32'));
  return round(buf.readFloatLE((row * meta.width + col) * 4));
}
