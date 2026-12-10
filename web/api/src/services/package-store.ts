// Ghi nội dung gói nhập vào kho (tách từ packages.ts, giới hạn ~300 dòng): asset + provenance → bảng assets (thiếu
// provenance → ChoDuyet, FR-WEB-66), brief trong gói → brief_versions (hash khớp → DaXacNhan). T-0092.
import { createHash } from 'node:crypto';

import type { SourceFile } from '@gamestudio/cli/lib';

import { assets, briefVersions } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { SessionUser } from '../http/types.js';

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

/** Asset trong gói: assets/<id>/<ver>/<tệp> (hoặc assets/<đường>) → hàng assets + tệp trong kho. */
export async function storeAssets(
  d: AppDeps,
  gameId: string,
  files: Map<string, SourceFile>,
  missing: Set<string>,
): Promise<number> {
  let n = 0;
  for (const [k, f] of files) {
    if (!k.startsWith('assets/') || k.endsWith('.provenance.json')) continue;
    const rel = k.slice('assets/'.length);
    const m = /^([a-z0-9][a-z0-9-]*)\/([1-9]\d*)\/(.+)$/.exec(rel);
    const assetId = m
      ? (m[1] as string)
      : rel
          .replace(/\.[^.]+$/, '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 80) || 'asset';
    const version = m ? Number(m[2]) : 1;
    const objectKey = `private/assets/${gameId}/${assetId}/${version}`;
    const body = f.read();
    // Tên tệp trong kho: từng đoạn chỉ [A-Za-z0-9._-] (khoá ObjectStore), không '.'/'..' (NFR-WEB-09).
    const name = ((m ? (m[3] as string) : rel.split('/').at(-1)) ?? 'file')
      .split('/')
      .map((x) => x.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+$/, '_'))
      .join('/');
    await d.objects.put(`${objectKey}/${name}`, body);
    let source: Record<string, unknown> = {};
    const prov = files.get(`${k}.provenance.json`);
    if (prov)
      try {
        source = JSON.parse(prov.read().toString('utf8')) as Record<string, unknown>;
      } catch {
        missing.add(k);
      }
    const ok = !missing.has(k) && typeof source['license'] === 'string';
    await d.db
      .insert(assets)
      .values({
        gameId,
        assetId,
        version,
        name: assetId,
        kind: String(source['kind'] ?? rel.split('.').at(-1) ?? 'file'),
        status: ok ? 'DaDuyet' : 'ChoDuyet',
        source: {
          origin: source['origin'] ?? source['type'] ?? '',
          license: source['license'] ?? '',
          author: source['author'],
          url: source['url'],
        },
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
  const confirmed = hash === `sha256:${sha(json)}`;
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
