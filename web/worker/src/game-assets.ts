// Dựng lại games/<id>/assets/ cho engine từ kho (T-0097; FR-WEB-66, 69; PSC-WEB-03; SRS-04 §6.1, CR-17).
// Game nhập từ engine: registry.json + provenance/<id>@<n>.json ở private/assets/<gameId>/_meta/, tệp của từng asset ở
// private/assets/<gameId>/<id>/<n>/. Engine (placement, animals) đọc assets/registry.json và tệp theo đường trong registry
// (vd models/<id>/v<n>/lod0.glb), nên chép mỗi asset vào thư mục đó. Chỉ nhận thư mục đúng dạng <loại>/<id>/v<n>.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ObjectStore } from '@gamestudio/web-shared/node';

const DIR = /^([a-z0-9_-]+)\/([a-z0-9][a-z0-9-]*)\/v([1-9]\d*)$/;

export const assetMetaKey = (gameId: string): string => `private/assets/${gameId}/_meta`;

/** Thư mục engine của từng asset trong registry: `<id>@<n>` → ['models/<id>/v<n>', …]. Đường lạ bị bỏ qua. */
export function registryDirs(registry: unknown): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const list = (registry as { assets?: unknown } | null)?.assets;
  if (!Array.isArray(list)) return out;
  for (const a of list as { id?: unknown; version?: unknown; files?: unknown }[]) {
    const key = `${String(a.id)}@${String(a.version)}`;
    const dirs = new Set<string>();
    for (const f of Object.values((a.files ?? {}) as Record<string, unknown>)) {
      if (typeof f !== 'string') continue;
      const dir = f.split('/').slice(0, -1).join('/');
      const m = DIR.exec(dir);
      if (m && m[2] === a.id && Number(m[3]) === a.version) dirs.add(dir);
    }
    if (dirs.size) out.set(key, [...dirs].sort());
  }
  return out;
}

/** Ghi registry.json, provenance/ và tệp asset vào assetsDir. Trả số asset đã chép (0 khi game không có registry). */
export async function restoreAssets(objects: ObjectStore, gameId: string, assetsDir: string): Promise<number> {
  const meta = assetMetaKey(gameId);
  const reg = await objects.get(`${meta}/registry.json`);
  if (!reg) return 0;
  mkdirSync(assetsDir, { recursive: true });
  writeFileSync(join(assetsDir, 'registry.json'), reg);
  await objects.getDir(`${meta}/provenance`, join(assetsDir, 'provenance'));
  let registry: unknown;
  try {
    registry = JSON.parse(reg.toString('utf8'));
  } catch {
    return 0;
  }
  let n = 0;
  for (const [key, dirs] of registryDirs(registry)) {
    const [id, v] = key.split('@') as [string, string];
    for (const dir of dirs)
      if (await objects.getDir(`private/assets/${gameId}/${id}/${v}`, join(assetsDir, ...dir.split('/')))) n++;
  }
  return n;
}
