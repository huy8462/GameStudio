// Xuất bản (PSC-WEB-09, 21; FR-WEB-37, 38, 39, 64; FR-AST-30; EP-WEB-29). Api: kiểm provenance (ERR-WEB-10), dựng
// credit, tạo job publish; worker chạy engine publish + QA nhẹ, chép bản bất biến vào public/play/<publicId>/ và ghi
// publications (web/worker/src/publish.ts). Bản "chưa đạt" chờ chủ game xác nhận. T-0089.
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';

import {
  AppError,
  buildCredits,
  collectAssetRefs,
  missingProvenance,
  parseAssetRef,
  type CreditAsset,
  type Credits,
  type PublicationView,
} from '@gamestudio/web-shared';

import type { Db } from '../db/client.js';
import { assets, assetUsages, publications } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { GameRow, SessionUser } from '../http/types.js';
import { audit } from './audit.js';
import { diffData } from './diff.js';
import { emit } from './events.js';
import { createJob } from './jobs.js';
import { readHead, readVersion } from './versions.js';

type PubRow = typeof publications.$inferSelect;
type Ctx = { ip: string; requestId: string };

export function pubView(p: PubRow): PublicationView {
  return {
    id: p.id,
    publicId: p.publicId,
    n: p.n,
    dataVersion: p.dataVersion,
    notMet: p.notMet,
    confirmed: p.confirmedAt !== null,
    qa: (p.qa as PublicationView['qa'] | null) ?? { result: 'chua_chay', reasons: [] },
    url: `/play/${p.publicId}/`,
    createdAt: p.createdAt.toISOString(),
    takenDownAt: p.takenDownAt?.toISOString() ?? null,
    takedownReason: p.takedownReason,
    changes: p.changes as PublicationView['changes'],
    changesMore: p.changesMore,
    credits: p.credits as Credits,
  };
}

/** Asset của game: do game sở hữu + dùng lại từ game khác qua asset_usages (FR-AST-37). */
export async function gameAssets(db: Db, gameId: string, refs: readonly string[]): Promise<CreditAsset[]> {
  const ids = refs.map(parseAssetRef).filter((x): x is { assetId: string; version: number } => x !== null);
  if (ids.length === 0) return [];
  const used = await db.select().from(assetUsages).where(eq(assetUsages.gameId, gameId));
  const owners = new Map(used.map((u) => [`${u.assetId}@${u.version}`, u.ownerGameId]));
  const rows = await db
    .select()
    .from(assets)
    .where(
      and(
        inArray(assets.gameId, [gameId, ...new Set(used.map((u) => u.ownerGameId))]),
        inArray(
          assets.assetId,
          ids.map((i) => i.assetId),
        ),
      ),
    );
  const out: CreditAsset[] = [];
  for (const r of rows) {
    const key = `${r.assetId}@${r.version}`;
    if (r.gameId !== gameId && owners.get(key) !== r.gameId) continue;
    out.push({ ref: `asset:${key}`, name: r.name, kind: r.kind, status: r.status, source: r.source as object });
  }
  return out;
}

/** EP-WEB-29: kiểm provenance rồi tạo job publish (singleton theo dữ liệu). */
export async function requestPublish(
  d: AppDeps,
  u: SessionUser,
  g: GameRow,
  body: { acceptNotMet?: unknown },
  ctx: Ctx,
): Promise<{ jobId: string; warning?: string }> {
  const head = await readHead(d.db, g.id);
  const refs = collectAssetRefs(head.data);
  const list = await gameAssets(d.db, g.id, refs);
  const missing = missingProvenance(refs, list);
  if (missing.length > 0) throw new AppError('ERR-WEB-10', { n: missing.length, list: missing.slice(0, 50) });
  const credits = buildCredits(list, head.data);
  const r = await createJob(d, u, g, 'publish', {
    params: { acceptNotMet: body.acceptNotMet === true, credits },
  });
  await audit(d, {
    userId: u.id,
    action: 'publish',
    objectType: 'game',
    objectId: g.id,
    after: { jobId: r.job.id },
    ...ctx,
  });
  return { jobId: r.job.id, ...(r.warning ? { warning: r.warning } : {}) };
}

/** SCR-WEB-09 trước xác nhận (PSC-WEB-21): thay đổi theo đối tượng từ bản xuất bản trước tới head. */
export async function publishPreview(d: AppDeps, g: GameRow) {
  const head = await readHead(d.db, g.id);
  const prev = (await listPublications(d.db, g.id)).find((p) => !p.takenDownAt);
  const refs = collectAssetRefs(head.data);
  const missing = missingProvenance(refs, await gameAssets(d.db, g.id, refs));
  const base = prev ? await readVersion(d.db, g.id, prev.dataVersion) : null;
  return {
    headVersion: head.version,
    previous: prev ? { n: prev.n, dataVersion: prev.dataVersion } : null,
    diff: base ? diffData(base.data, head.data) : [],
    missingProvenance: missing,
    openPublications: (await listPublications(d.db, g.id)).filter((p) => !p.takenDownAt).length,
  };
}

export async function listPublications(db: Db, gameId: string): Promise<PublicationView[]> {
  const rows = await db
    .select()
    .from(publications)
    .where(eq(publications.gameId, gameId))
    .orderBy(desc(publications.n));
  return rows.map(pubView);
}

export async function getPublication(db: Db, id: string): Promise<PubRow | null> {
  return (await db.select().from(publications).where(eq(publications.id, id)).limit(1))[0] ?? null;
}

/** Chủ game xác nhận bản "chưa đạt" (MSG-WEB-03) → dùng được cho link. */
export async function confirmPublication(d: AppDeps, u: SessionUser, p: PubRow, ctx: Ctx): Promise<PublicationView> {
  if (p.takenDownAt) throw new AppError('ERR-WEB-09');
  const [row] = await d.db
    .update(publications)
    .set({ confirmedAt: p.confirmedAt ?? new Date(d.now()) })
    .where(and(eq(publications.id, p.id), isNull(publications.takenDownAt)))
    .returning();
  await audit(d, {
    userId: u.id,
    action: 'publish_confirm_not_met',
    objectType: 'publication',
    objectId: p.id,
    ...ctx,
  });
  await emit(d.db, `game:${p.gameId}`, 'publication.changed', { id: p.id });
  return pubView(row as PubRow);
}
