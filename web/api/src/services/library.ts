// Kho asset dùng chung (FR-AST-36, 37, 38; FR-WEB-57; DDD-08 EP-WEB-21, 25; DDD-03 TBL-AST-03 rút gọn). Asset DaDuyet
// của mọi game vào kho; game khác dùng bằng tham chiếu assetId@version (asset_usages), không nhân bản tệp. Asset đang
// được game khác dùng không xoá được, chỉ NgungDung (ẩn khỏi tìm mặc định). T-0093.
import { and, eq, inArray, ne, sql } from 'drizzle-orm';

import { AppError, hasProvenance } from '@gamestudio/web-shared';

import { assets, assetUsages, gameMembers, games } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { GameRow, SessionUser } from '../http/types.js';
import { audit } from './audit.js';

type Row = typeof assets.$inferSelect;
type Ctx = { ip: string; requestId: string };

export interface LibraryQuery {
  q?: string;
  kind?: string;
  tag?: string;
  source?: string;
  license?: string;
  maxTri?: number;
  status?: string;
}

export interface LibraryItem {
  ref: string;
  ownerGameId: string;
  ownerGameName: string;
  assetId: string;
  version: number;
  name: string;
  kind: string;
  status: string;
  tags: string[];
  origin: string;
  license: string;
  triLod0: number | null;
  usedBy: number;
  provenanceOk: boolean;
}

const s = (v: unknown) => (typeof v === 'string' ? v : '');
const tri = (r: Row): number | null => {
  const m = r.metrics as { triLod0?: unknown; tri?: unknown };
  const v = m.triLod0 ?? m.tri;
  return typeof v === 'number' ? v : null;
};

async function usageCounts(d: AppDeps): Promise<Map<string, number>> {
  const rows = await d.db
    .select({
      owner: assetUsages.ownerGameId,
      id: assetUsages.assetId,
      v: assetUsages.version,
      n: sql<number>`count(*)::int`,
    })
    .from(assetUsages)
    .groupBy(assetUsages.ownerGameId, assetUsages.assetId, assetUsages.version);
  return new Map(rows.map((r) => [`${r.owner}/${r.id}@${r.v}`, r.n]));
}

function item(r: Row & { gameName: string }, used: Map<string, number>): LibraryItem {
  const src = r.source as Record<string, unknown>;
  return {
    ref: `asset:${r.assetId}@${r.version}`,
    ownerGameId: r.gameId,
    ownerGameName: r.gameName,
    assetId: r.assetId,
    version: r.version,
    name: r.name,
    kind: r.kind,
    status: r.status,
    tags: (r.tags as string[]) ?? [],
    origin: s(src['origin']),
    license: s(src['license']),
    triLod0: tri(r),
    usedBy: used.get(`${r.gameId}/${r.assetId}@${r.version}`) ?? 0,
    provenanceOk: hasProvenance({ ref: '', name: r.name, kind: r.kind, status: 'DaDuyet', source: src }),
  };
}

async function rowsWithGame(d: AppDeps, where?: ReturnType<typeof and>) {
  const rows = await d.db
    .select({ a: assets, gameName: games.name })
    .from(assets)
    .innerJoin(games, eq(games.id, assets.gameId))
    .where(and(ne(games.status, 'DaXoa'), where))
    .limit(2000);
  return rows.map((r) => ({ ...r.a, gameName: r.gameName }));
}

function matches(i: LibraryItem, q: LibraryQuery): boolean {
  const t = (q.q ?? '').trim().toLowerCase();
  if (t && !`${i.name} ${i.assetId} ${i.tags.join(' ')}`.toLowerCase().includes(t)) return false;
  if (q.kind && i.kind !== q.kind) return false;
  if (q.tag && !i.tags.includes(q.tag)) return false;
  if (q.source && !i.origin.toLowerCase().includes(q.source.toLowerCase())) return false;
  if (q.license && i.license.toLowerCase() !== q.license.toLowerCase()) return false;
  if (q.maxTri !== undefined && (i.triLod0 === null || i.triLod0 > q.maxTri)) return false;
  return true;
}

/** EP-WEB-21: tìm trong kho chung; mặc định chỉ DaDuyet (NgungDung ẩn, FR-AST-38). */
export async function searchLibrary(d: AppDeps, q: LibraryQuery): Promise<LibraryItem[]> {
  const status = q.status === 'NgungDung' ? 'NgungDung' : 'DaDuyet';
  const used = await usageCounts(d);
  return (await rowsWithGame(d, and(eq(assets.status, status))))
    .map((r) => item(r, used))
    .filter((i) => matches(i, q))
    .sort((a, b) => a.name.localeCompare(b.name) || b.version - a.version)
    .slice(0, 200);
}

/** FR-AST-37: game đích dùng asset của game khác (tham chiếu, không chép tệp). */
export async function useAsset(
  d: AppDeps,
  u: SessionUser,
  g: GameRow,
  body: { ownerGameId?: unknown; assetId?: unknown; version?: unknown },
): Promise<{ ref: string }> {
  const owner = s(body.ownerGameId);
  const id = s(body.assetId);
  const v = Number(body.version);
  const a = (
    await d.db
      .select()
      .from(assets)
      .where(and(eq(assets.gameId, owner), eq(assets.assetId, id), eq(assets.version, v)))
      .limit(1)
  )[0];
  if (!a || a.status !== 'DaDuyet') throw new AppError('ERR-GEN-404');
  if (owner !== g.id)
    await d.db
      .insert(assetUsages)
      .values({ gameId: g.id, assetId: id, version: v, ownerGameId: owner, addedBy: u.id, usedAt: new Date(d.now()) })
      .onConflictDoNothing();
  return { ref: `asset:${id}@${v}` };
}

async function loadOwned(d: AppDeps, u: SessionUser, owner: string, id: string, v: number): Promise<Row> {
  const a = (
    await d.db
      .select()
      .from(assets)
      .where(and(eq(assets.gameId, owner), eq(assets.assetId, id), eq(assets.version, v)))
      .limit(1)
  )[0];
  if (!a) throw new AppError('ERR-GEN-404');
  if (u.role !== 'admin') {
    const m = await d.db
      .select()
      .from(gameMembers)
      .where(and(eq(gameMembers.gameId, owner), eq(gameMembers.userId, u.id), eq(gameMembers.perm, 'chu')));
    if (m.length === 0) throw new AppError('ERR-WEB-04');
  }
  return a;
}

const others = async (d: AppDeps, a: Row) =>
  (
    await d.db
      .select({ g: assetUsages.gameId })
      .from(assetUsages)
      .where(
        and(
          eq(assetUsages.ownerGameId, a.gameId),
          eq(assetUsages.assetId, a.assetId),
          eq(assetUsages.version, a.version),
        ),
      )
  ).map((r) => r.g);

/** EP-WEB-25 (API-WEB-44): admin hoặc chủ game sở hữu; FR-AST-38. */
export async function deprecateAsset(
  d: AppDeps,
  u: SessionUser,
  key: { owner: string; assetId: string; version: number },
  replacementRef: unknown,
  ctx: Ctx,
): Promise<{ status: 'NgungDung'; affectedGames: string[] }> {
  const a = await loadOwned(d, u, key.owner, key.assetId, key.version);
  const rep =
    typeof replacementRef === 'string' && /^asset:[a-z0-9][a-z0-9._-]*@\d+$/.test(replacementRef)
      ? replacementRef
      : null;
  await d.db
    .update(assets)
    .set({ status: 'NgungDung', replacementRef: rep, updatedAt: new Date(d.now()) })
    .where(and(eq(assets.gameId, a.gameId), eq(assets.assetId, a.assetId), eq(assets.version, a.version)));
  const affected = await others(d, a);
  await audit(d, {
    userId: u.id,
    action: 'asset_deprecate',
    objectType: 'asset',
    objectId: `${a.gameId}/${a.assetId}@${a.version}`,
    after: { replacementRef: rep, affected },
    ...ctx,
  });
  return { status: 'NgungDung', affectedGames: affected };
}

/** Xoá asset: chặn khi ≥ 1 game khác đang dùng (FR-AST-38). */
export async function deleteAsset(
  d: AppDeps,
  u: SessionUser,
  key: { owner: string; assetId: string; version: number },
  ctx: Ctx,
): Promise<void> {
  const a = await loadOwned(d, u, key.owner, key.assetId, key.version);
  const used = await others(d, a);
  if (used.length > 0)
    throw new AppError('ERR-GEN-400', { chiTiet: `đang được ${used.length} game khác dùng, chỉ Ngừng dùng được` });
  await d.db
    .delete(assets)
    .where(and(eq(assets.gameId, a.gameId), eq(assets.assetId, a.assetId), eq(assets.version, a.version)));
  if (a.objectKey) await d.objects.remove(a.objectKey);
  await audit(d, {
    userId: u.id,
    action: 'asset_delete',
    objectType: 'asset',
    objectId: `${a.gameId}/${a.assetId}@${a.version}`,
    ...ctx,
  });
}

/** FR-WEB-57: toàn kho cho quản trị, lọc thiếu provenance / license / NgungDung. */
export async function adminAssets(
  d: AppDeps,
  f: { missing?: boolean; license?: string; status?: string; gameIds?: string[] },
) {
  const used = await usageCounts(d);
  const rows = await rowsWithGame(d, f.gameIds?.length ? and(inArray(assets.gameId, f.gameIds)) : undefined);
  return rows
    .map((r) => item(r, used))
    .filter(
      (i) =>
        (!f.missing || !i.provenanceOk) &&
        (!f.license || i.license.toLowerCase() === f.license.toLowerCase()) &&
        (!f.status || i.status === f.status),
    )
    .slice(0, 500);
}
