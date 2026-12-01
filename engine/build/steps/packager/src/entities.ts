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

/** T-0055 (FR-RTM-18 credit SCR-RTM-05; FR-AST-29, 30): credit của asset mà game dùng (đồ bố trí, động vật), lấy từ
 * assets/provenance/<ref>.json; CC0 ghi tác giả, tên, giấy phép, nguồn; generator ghi họ sinh bằng mã. Sắp theo ref. */
export function credits(gameDir: string | undefined, refs: Iterable<string>): Record<string, string>[] {
  if (!gameDir) return [];
  const out: Record<string, string>[] = [];
  for (const ref of [...new Set(refs)].sort()) {
    const p = join(gameDir, 'assets/provenance', `${ref}.json`);
    let doc: Record<string, unknown>;
    try {
      doc = JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>;
    } catch {
      continue;
    }
    const type = String(doc['type'] ?? '');
    const c: Record<string, string> = { asset: ref, type };
    for (const k of ['title', 'author', 'license', 'url', 'sourceName', 'family', 'by'])
      if (typeof doc[k] === 'string') c[k] = doc[k] as string;
    out.push(c);
  }
  return out;
}

/** Ref asset (`<id>@<v>`) mà một bước theo zone dùng: khoá assets của placement.json, thư mục animals/assets/<ref>. */
export function usedRefs(placeDirs: Iterable<string>, animalDirs: Iterable<string>): string[] {
  const out: string[] = [];
  for (const d of placeDirs) {
    try {
      const doc = JSON.parse(readFileSync(join(d, 'placement/placement.json'), 'utf8')) as {
        assets?: Record<string, unknown>;
      };
      out.push(...Object.keys(doc.assets ?? {}));
    } catch {
      /* zone không có bố trí */
    }
  }
  for (const d of animalDirs) {
    try {
      const doc = JSON.parse(readFileSync(join(d, 'animals/animals.json'), 'utf8')) as {
        animals?: { model?: string }[];
      };
      for (const a of doc.animals ?? []) {
        const m = /assets\/([^/]+)\//.exec(a.model ?? '');
        if (m?.[1]) out.push(m[1]);
      }
    } catch {
      /* zone không có động vật */
    }
  }
  return out;
}
