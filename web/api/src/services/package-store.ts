// Ghi nội dung gói nhập vào kho (tách từ packages.ts, giới hạn ~300 dòng): asset + provenance → bảng assets (thiếu
// provenance → ChoDuyet, FR-WEB-66), brief trong gói → brief_versions (hash.txt đúng dạng → DaXacNhan). T-0092, T-0096.
import { createHash } from 'node:crypto';

import { engineAssetOf, isAssetMeta, provenanceKeyOf, type SourceFile } from '@gamestudio/cli/lib';

import { assets, briefVersions } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { SessionUser } from '../http/types.js';

const HASH_RE = /^sha256:[0-9a-f]{64}$/;
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

/** Mục registry.json của engine (asset-registry/1): license, nguồn, loại theo id@version. */
function registryOf(files: Map<string, SourceFile>): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>();
  const f = files.get('assets/registry.json');
  if (!f) return out;
  try {
    const r = JSON.parse(f.read().toString('utf8')) as { assets?: Record<string, unknown>[] };
    for (const a of r.assets ?? []) out.set(`${String(a['id'])}@${String(a['version'])}`, a);
  } catch {
    /* registry hỏng: coi như không có, asset vào ChoDuyet */
  }
  return out;
}

const slug = (rel: string): string =>
  rel
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'asset';

/** Vị trí asset trong gói: assets/<id>/<ver>/<tệp>, bố cục engine assets/<loại>/<id>/v<n>/<tệp> (T-0096), hoặc assets/<đường>. */
function locate(rel: string, k: string): { assetId: string; version: number; name: string } {
  const e = engineAssetOf(k);
  if (e) return { assetId: e.id, version: e.version, name: rel.split('/').slice(3).join('/') };
  const m = /^([a-z0-9][a-z0-9-]*)\/([1-9]\d*)\/(.+)$/.exec(rel);
  if (m) return { assetId: m[1] as string, version: Number(m[2]), name: m[3] as string };
  return { assetId: slug(rel), version: 1, name: rel.split('/').at(-1) ?? 'file' };
}

/** Asset trong gói → hàng assets + tệp trong kho. Provenance: <tệp>.provenance.json hoặc provenance/<id>@<n>.json + registry. */
export async function storeAssets(
  d: AppDeps,
  gameId: string,
  files: Map<string, SourceFile>,
  missing: Set<string>,
): Promise<number> {
  const registry = registryOf(files);
  // T-0097: giữ registry.json + provenance/<id>@<n>.json của engine để worker dựng lại assets/ khi build (engine đọc
  // registry ở bước placement, animals). Khoá _meta không trùng assetId ([a-z0-9-]).
  const reg = files.get('assets/registry.json');
  if (reg) await d.objects.put(`private/assets/${gameId}/_meta/registry.json`, reg.read());
  for (const [k, f] of files) {
    const m = /^assets\/provenance\/([a-z0-9][a-z0-9-]*@[1-9]\d*\.json)$/.exec(k);
    if (m) await d.objects.put(`private/assets/${gameId}/_meta/provenance/${m[1] as string}`, f.read());
  }
  let n = 0;
  for (const [k, f] of files) {
    if (!k.startsWith('assets/') || isAssetMeta(k)) continue;
    const rel = k.slice('assets/'.length);
    const loc = locate(rel, k);
    const { assetId, version } = loc;
    const objectKey = `private/assets/${gameId}/${assetId}/${version}`;
    const body = f.read();
    // Tên tệp trong kho: từng đoạn chỉ [A-Za-z0-9._-] (khoá ObjectStore), không '.'/'..' (NFR-WEB-09).
    const name = (loc.name || 'file')
      .split('/')
      .map((x) => x.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+$/, '_'))
      .join('/');
    await d.objects.put(`${objectKey}/${name}`, body);
    const entry = registry.get(`${assetId}@${version}`) ?? {};
    let source: Record<string, unknown> = {};
    const provKey = provenanceKeyOf(k, files);
    const prov = provKey ? files.get(provKey) : undefined;
    if (prov)
      try {
        source = JSON.parse(prov.read().toString('utf8')) as Record<string, unknown>;
      } catch {
        missing.add(k);
      }
    const license = source['license'] ?? entry['license'];
    const origin = source['origin'] ?? source['type'] ?? entry['source'] ?? '';
    const ok = !missing.has(k) && typeof license === 'string' && license !== '';
    await d.db
      .insert(assets)
      .values({
        gameId,
        assetId,
        version,
        name: typeof entry['name'] === 'string' ? entry['name'] : assetId,
        kind: String(source['kind'] ?? entry['kind'] ?? rel.split('.').at(-1) ?? 'file'),
        status: ok ? 'DaDuyet' : 'ChoDuyet',
        source: { origin, license: license ?? '', author: source['author'], url: source['url'] },
        objectKey,
        sha256: sha(body),
      })
      .onConflictDoNothing();
    n++;
  }
  return n;
}

export async function storeBrief(
  d: AppDeps,
  u: SessionUser,
  gameId: string,
  files: Map<string, SourceFile>,
): Promise<string> {
  const ns = [...files.keys()]
    .map((k) => /^brief\/v([1-9]\d*)\/brief\.json$/.exec(k)?.[1])
    .filter((x): x is string => !!x)
    .map(Number)
    .sort((a, b) => b - a);
  const n = ns[0];
  if (n === undefined) return 'ChuaCo';
  const json = files.get(`brief/v${n}/brief.json`)?.read().toString('utf8') ?? '{}';
  const md =
    files.get(`brief/v${n}/game-brief.md`)?.read().toString('utf8') ??
    files.get('game-brief.md')?.read().toString('utf8') ??
    '';
  const hash = files.get(`brief/v${n}/hash.txt`)?.read().toString('utf8').trim();
  // T-0096 (CR-17): cùng luật với engine (guards.briefStatus, DDD-01 §4): hash.txt đúng dạng = đã xác nhận. Không băm
  // lại brief.json thô: engine băm theo PSC-INT-09 (brief + initData lúc xác nhận) nên không tính lại được từ gói.
  const confirmed = hash !== undefined && HASH_RE.test(hash);
  await d.db.insert(briefVersions).values({
    gameId,
    n: 1,
    brief: JSON.parse(json) as object,
    briefMd: md,
    status: confirmed ? 'DaXacNhan' : 'ChoXacNhan',
    ...(confirmed ? { confirmedBy: u.id, confirmedAt: new Date(d.now()) } : {}),
  });
  return confirmed ? 'DaXacNhan' : 'ChoXacNhan';
}
