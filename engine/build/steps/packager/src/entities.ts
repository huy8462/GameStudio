// T-0054 (FR-RTM-19, 20; DTO-RTM-01 runtime, DTO-RTM-02 RuntimeData.entities.interactions, state): đọc entity "chỉ runtime"
// của game (data/entities/interactions/*.json, kiểm interaction/1) để packager chép vào manifest.runtime. Sắp theo id để
// manifest tất định; id trùng là lỗi dữ liệu.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { validate } from '@gamestudio/schema';

export class EntityDataError extends Error {
  readonly exitCode = 4;
}

export interface EntityFiles {
  gameDir?: string | undefined;
  files?: readonly string[] | undefined;
}

/** Đọc mọi tệp dưới `data/entities/<kind>/`, kiểm schema, sắp theo id. */
export function readEntities(src: EntityFiles, folder: string, kind: 'interaction'): Record<string, unknown>[] {
  if (!src.gameDir || !src.files) return [];
  const prefix = `data/entities/${folder}/`;
  const out: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const f of src.files.filter((x) => x.startsWith(prefix) && x.endsWith('.json')).sort()) {
    const doc = JSON.parse(readFileSync(join(src.gameDir, f), 'utf8')) as Record<string, unknown>;
    const errs = validate(kind, doc);
    if (errs.length > 0)
      throw new EntityDataError(`packager: ${f} sai schema ${kind}/1: ${errs[0]?.instancePath} ${errs[0]?.message}`);
    const id = String(doc['id']);
    if (seen.has(id)) throw new EntityDataError(`packager: ${kind} '${id}' trùng id (${f})`);
    seen.add(id);
    const { $schema: _s, ...rest } = doc;
    out.push(rest);
  }
  return out.sort((a, b) => (String(a['id']) < String(b['id']) ? -1 : String(a['id']) > String(b['id']) ? 1 : 0));
}
