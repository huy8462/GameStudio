// selectContext (DDD-01 PSC-INT-07 bước ctx): chỉ mục tên mọi đối tượng + tệp khớp từ khoá + game.json, world.json
// (bỏ mảng lớn), cắt ≤ CONTEXT_MAX_CHARS (≈ 30k token, 1 token ≈ 3 ký tự tiếng Việt). Tất định. T-0082.
import type { GameDataFiles } from '../types.js';

export const CONTEXT_MAX_CHARS = 90_000;

const fold = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Dòng chỉ mục: "<tệp> · id · tên/loài". */
export function nameIndex(data: GameDataFiles): string[] {
  const out: string[] = [];
  for (const file of Object.keys(data).sort()) {
    const v = data[file];
    if (!isObj(v)) continue;
    const label = [v['name'], v['species'], v['title'], v['role']].filter((x) => typeof x === 'string').join(' · ');
    if (file.startsWith('entities/') || file.startsWith('dialogue/'))
      out.push(`${file} · ${String(v['id'] ?? '')}${label ? ` · ${label}` : ''}`);
  }
  const w = data['world.json'];
  if (isObj(w)) {
    for (const k of ['zones', 'regions', 'placedObjects'] as const) {
      const arr = w[k];
      if (Array.isArray(arr))
        arr.forEach((o, i) => {
          if (isObj(o))
            out.push(`world.json/${k}/${i} · ${String(o['id'] ?? '')} ${String(o['kind'] ?? o['assetId'] ?? '')}`);
        });
    }
  }
  return out;
}

/** world.json không kèm mảng dài (vegetation, water…): giữ zones, regions, placedObjects, atmosphere, timeOfDay. */
function worldLite(w: unknown): unknown {
  if (!isObj(w)) return w;
  const keep = [
    'zones',
    'regions',
    'placedObjects',
    'playArea',
    'timeOfDay',
    'atmosphere',
    'postFx',
    'spawns',
    'weather',
  ];
  return Object.fromEntries(Object.entries(w).filter(([k]) => keep.includes(k)));
}

export function selectContext(data: GameDataFiles, request: string, max = CONTEXT_MAX_CHARS): string {
  const words = fold(request)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
  const parts: string[] = [];
  parts.push(`## Chỉ mục đối tượng\n${nameIndex(data).join('\n')}`);
  parts.push(`## game.json\n${JSON.stringify(data['game.json'] ?? {})}`);
  parts.push(`## world.json (rút gọn)\n${JSON.stringify(worldLite(data['world.json']))}`);
  const scored = Object.keys(data)
    .filter((f) => f.startsWith('entities/') || f.startsWith('dialogue/'))
    .map((f) => {
      const hay = fold(`${f} ${JSON.stringify(data[f]).slice(0, 400)}`);
      return { f, score: words.filter((w) => hay.includes(w)).length };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.f.localeCompare(b.f));
  for (const { f } of scored) parts.push(`## ${f}\n${JSON.stringify(data[f])}`);
  let text = '';
  for (const p of parts) {
    if (text.length + p.length + 2 > max) break;
    text += `${p}\n\n`;
  }
  return text.trimEnd();
}
