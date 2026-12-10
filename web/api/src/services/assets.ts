// Duyệt asset trên web (SCR-AST-01, FR-AST-34, FR-AST-33 hai vòng cho rủi ro cao, FR-AST-35 duyệt cả lưới; FR-WEB-15
// thông báo trong chat; FR-WEB-23 thư viện DaDuyet để kéo thả). T-0083. Bảng assets theo game (CR-15).
import { and, asc, desc, eq, inArray } from 'drizzle-orm';

import { AppError } from '@gamestudio/web-shared';

import { assetReviews, assets, chatMessages, gameMembers } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { GameRow, SessionUser } from '../http/types.js';
import { emit, notify } from './events.js';

export const REJECT_REASONS = ['lech_phong_cach', 'vuot_ngan_sach', 'loi_hinh', 'khac'] as const;
type Row = typeof assets.$inferSelect;

export interface AssetView {
  assetId: string;
  version: number;
  name: string;
  kind: string;
  status: Row['status'];
  risk: Row['risk'];
  round: number;
  rounds: number;
  metrics: unknown;
  source: unknown;
  images: string[];
  minorVariant: boolean;
  ref: string;
}

const rounds = (r: Row) => (r.risk === 'cao' ? 2 : 1);
const view = (r: Row): AssetView => ({
  assetId: r.assetId,
  version: r.version,
  name: r.name,
  kind: r.kind,
  status: r.status,
  risk: r.risk,
  round: r.round,
  rounds: rounds(r),
  metrics: r.metrics,
  source: r.source,
  images: r.images as string[],
  minorVariant: r.minorVariant,
  ref: `asset:${r.assetId}@${r.version}`,
});

export async function listAssets(d: AppDeps, g: GameRow, status?: string): Promise<AssetView[]> {
  const cond = [eq(assets.gameId, g.id)];
  if (status === 'ChoDuyet' || status === 'DaDuyet' || status === 'TuChoi') cond.push(eq(assets.status, status));
  const rows = await d.db
    .select()
    .from(assets)
    .where(and(...cond))
    .orderBy(asc(assets.name), desc(assets.version));
  return rows.map(view);
}

/** Đăng ký asset chờ duyệt (job asset của worker, nhập CC0) + tin chat "có N asset chờ duyệt" (FR-WEB-15). */
export async function registerAssets(
  d: AppDeps,
  gameId: string,
  items: Omit<typeof assets.$inferInsert, 'gameId' | 'status' | 'round'>[],
): Promise<void> {
  if (items.length === 0) return;
  await d.db
    .insert(assets)
    .values(items.map((i) => ({ ...i, gameId, status: 'ChoDuyet' as const, round: 0 })))
    .onConflictDoNothing();
  const pending = await d.db
    .select({ a: assets.assetId })
    .from(assets)
    .where(and(eq(assets.gameId, gameId), eq(assets.status, 'ChoDuyet')));
  await d.db.insert(chatMessages).values({
    id: d.newId(),
    gameId,
    intakeId: null,
    authorId: null,
    kind: 'system',
    body: `Có ${pending.length} asset chờ duyệt.`,
    refId: 'asset-review',
    createdAt: new Date(d.now()),
  });
  await emit(d.db, `game:${gameId}`, 'asset.pending', { n: pending.length });
  const editors = await d.db
    .select({ u: gameMembers.userId })
    .from(gameMembers)
    .where(and(eq(gameMembers.gameId, gameId), inArray(gameMembers.perm, ['chu', 'sua'])));
  for (const e of editors)
    await notify(d, {
      userId: e.u,
      kind: 'asset_review',
      gameId,
      payload: { n: pending.length },
      groupKey: `asset:${gameId}`,
    });
}

async function one(d: AppDeps, g: GameRow, assetId: string, version: number): Promise<Row> {
  const r = (
    await d.db
      .select()
      .from(assets)
      .where(and(eq(assets.gameId, g.id), eq(assets.assetId, assetId), eq(assets.version, version)))
  )[0];
  if (!r) throw new AppError('ERR-GEN-404');
  return r;
}

export async function reviewAsset(
  d: AppDeps,
  u: SessionUser,
  g: GameRow,
  i: { assetId: string; version: number; decision: 'duyet' | 'tu_choi'; reason?: string; note?: string },
): Promise<AssetView> {
  const r = await one(d, g, i.assetId, i.version);
  if (r.status !== 'ChoDuyet') throw new AppError('ERR-GEN-400', { chiTiet: `asset đã ${r.status}` });
  let reason: string | null = null;
  if (i.decision === 'tu_choi') {
    const ok = (REJECT_REASONS as readonly string[]).includes(i.reason ?? '');
    const note = (i.note ?? '').trim().slice(0, 300);
    if (!ok || (i.reason === 'khac' && note.length === 0)) throw new AppError('ERR-AST-08', {}, '/reason');
    reason = note ? `${i.reason}: ${note}` : (i.reason as string);
  }
  const now = new Date(d.now());
  const round = r.round + (i.decision === 'duyet' ? 1 : 0);
  const status = i.decision === 'tu_choi' ? 'TuChoi' : round >= rounds(r) ? 'DaDuyet' : 'ChoDuyet';
  await d.db
    .update(assets)
    .set({ status, round, updatedAt: now })
    .where(and(eq(assets.gameId, g.id), eq(assets.assetId, i.assetId), eq(assets.version, i.version)));
  await d.db.insert(assetReviews).values({
    id: d.newId(),
    gameId: g.id,
    assetId: i.assetId,
    version: i.version,
    decision: i.decision,
    reason,
    byUser: u.id,
    at: now,
  });
  await emit(d.db, `game:${g.id}`, 'asset.reviewed', { assetId: i.assetId, version: i.version, status });
  return view(await one(d, g, i.assetId, i.version));
}

/** FR-AST-35: duyệt cả lưới — chỉ khi mọi asset chờ là biến thể nhỏ, rủi ro thường. */
export async function approveGrid(
  d: AppDeps,
  u: SessionUser,
  g: GameRow,
  keys: { assetId: string; version: number }[],
): Promise<number> {
  const rows = await d.db
    .select()
    .from(assets)
    .where(
      and(
        eq(assets.gameId, g.id),
        eq(assets.status, 'ChoDuyet'),
        inArray(
          assets.assetId,
          keys.map((k) => k.assetId),
        ),
      ),
    );
  const chosen = rows.filter((r) => keys.some((k) => k.assetId === r.assetId && k.version === r.version));
  if (chosen.length === 0 || chosen.some((r) => !r.minorVariant || r.risk === 'cao'))
    throw new AppError('ERR-GEN-400', { chiTiet: 'chỉ duyệt cả lưới khi toàn biến thể nhỏ, rủi ro thường' });
  for (const r of chosen) await reviewAsset(d, u, g, { assetId: r.assetId, version: r.version, decision: 'duyet' });
  return chosen.length;
}

export async function assetHistory(d: AppDeps, g: GameRow, assetId: string) {
  return d.db
    .select()
    .from(assetReviews)
    .where(and(eq(assetReviews.gameId, g.id), eq(assetReviews.assetId, assetId)))
    .orderBy(desc(assetReviews.at));
}
