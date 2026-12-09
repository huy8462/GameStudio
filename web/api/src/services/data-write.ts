// Ghi dữ liệu game từ editor/chat/JSON (MOD-WEB-17; PSC-WEB-04 ALG-WEB-04; FR-WEB-17, 24, 27, 28, 31). T-0082.
// Khoá sửa → baseVersion (409) → áp patch + kiểm schema (422, chỉ ra trường) → gộp mốc 60 s cùng người, cùng nguồn
// editor, mốc chưa được job đọc → ảnh hưởng (runtimeOnly/bước build) + cảnh báo ngân sách (không chặn).
import { and, desc, eq } from 'drizzle-orm';

import { impactFor } from '@gamestudio/cli/lib';
import { applyPatch, canonicalize, dataHash, type ImpactResult, type Json, type JsonPatchOp } from '@gamestudio/schema';
import { AppError, estimateBudget, type BudgetWarning } from '@gamestudio/web-shared';

import type { Db } from '../db/client.js';
import { gameHeads, gameVersions, games, jobs } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { GameRow, SessionUser } from '../http/types.js';
import { emit, invalidateStatus } from './events.js';
import { assertWriter } from './locks.js';
import { readHead, writeVersion, type VersionSource } from './versions.js';

export const MERGE_WINDOW_MS = 60_000;

export interface WriteResult {
  version: number;
  dataHash: string;
  merged: boolean;
  impact: ImpactResult;
  warnings: BudgetWarning[];
}

export function impactOf(d: AppDeps, data: Record<string, unknown>, ops: readonly JsonPatchOp[]): ImpactResult {
  return impactFor(
    d.config.stepsDir ?? 'engine/build/steps',
    data,
    ops.map((o) => o.path),
  );
}

export function schemaField(e: Extract<ReturnType<typeof applyPatch>, { ok: false }>['error']): string {
  if (e.code === 'patch') return `op ${e.opIndex}`;
  const [f, errs] = Object.entries(e.errors)[0] ?? ['', []];
  return `${f}${errs[0]?.instancePath ?? ''}`;
}

/** Trong giao dịch: áp patch lên head (đã khoá FOR UPDATE ở writeVersion/merge). */
export async function writeData(
  tx: Db,
  d: AppDeps,
  u: SessionUser,
  g: GameRow,
  i: { baseVersion: number; patch: JsonPatchOp[]; summary?: string; source: VersionSource },
): Promise<WriteResult> {
  const now = d.now();
  await assertWriter(tx, g.id, u, now);
  const head = await readHead(tx, g.id);
  if (head.version !== i.baseVersion) throw new AppError('ERR-WEB-07', { latestVersion: head.version });
  const r = applyPatch(head.data as Json, i.patch, { validate: true });
  if (!r.ok) {
    const field = schemaField(r.error);
    throw new AppError('ERR-WEB-08', { truong: field }, field);
  }
  const next = r.value.doc as Record<string, unknown>;
  const imp = impactOf(d, next, i.patch);
  const warnings = estimateBudget(next);
  const event = { impact: imp, ops: imp.runtimeOnly ? i.patch : undefined };
  const last = (
    await tx
      .select()
      .from(gameVersions)
      .where(and(eq(gameVersions.gameId, g.id), eq(gameVersions.n, head.version)))
  )[0];
  const usedByJob = last
    ? (
        await tx
          .select({ id: jobs.id })
          .from(jobs)
          .where(and(eq(jobs.gameId, g.id), eq(jobs.dataVersion, last.n)))
          .limit(1)
      ).length > 0
    : true;
  const merge =
    !!last &&
    i.source === 'editor' &&
    last.source === 'editor' &&
    last.authorId === u.id &&
    last.n > 1 &&
    now - last.at.getTime() < MERGE_WINDOW_MS &&
    !usedByJob;
  if (!merge) {
    const v = await writeVersion(tx, {
      gameId: g.id,
      authorId: u.id,
      at: new Date(now),
      source: i.source,
      summary: i.summary ?? '',
      data: next,
      patch: i.patch,
      event,
    });
    return { ...v, merged: false, impact: imp, warnings };
  }
  // FR-WEB-27: gộp vào mốc cuối (cửa sổ trượt 60 s tính từ thao tác cuối).
  const hash = dataHash(next);
  const addBytes = canonicalize(i.patch as unknown as Json).length;
  const lastPatch = (last.patch ?? []) as JsonPatchOp[];
  await tx
    .update(gameVersions)
    .set({
      at: new Date(now),
      dataHash: hash,
      ...(last.kind === 'full'
        ? { data: next }
        : { patch: [...lastPatch, ...i.patch], patchBytes: last.patchBytes + addBytes }),
      ...(i.summary && !last.summary ? { summary: i.summary.slice(0, 200) } : {}),
    })
    .where(and(eq(gameVersions.gameId, g.id), eq(gameVersions.n, last.n)));
  const h = (await tx.select().from(gameHeads).where(eq(gameHeads.gameId, g.id)))[0];
  await tx
    .update(gameHeads)
    .set({
      data: next,
      dataHash: hash,
      bytes: canonicalize(next as Json).length,
      patchBytesSinceFull: (h?.patchBytesSinceFull ?? 0) + (last.kind === 'full' ? 0 : addBytes),
    })
    .where(eq(gameHeads.gameId, g.id));
  await tx
    .update(games)
    .set({ updatedAt: new Date(now) })
    .where(eq(games.id, g.id));
  await emit(tx, `game:${g.id}`, 'data.version', {
    version: last.n,
    source: i.source,
    authorId: u.id,
    merged: true,
    ...event,
  });
  await invalidateStatus(tx, g.id);
  return { version: last.n, dataHash: hash, merged: true, impact: imp, warnings };
}

/** Bản kế cận cho client rebase sau 409 (PSC-WEB-04 nhánh client): trả mốc mới nhất. */
export async function latestVersions(db: Db, gameId: string, limit = 1) {
  return db
    .select()
    .from(gameVersions)
    .where(eq(gameVersions.gameId, gameId))
    .orderBy(desc(gameVersions.n))
    .limit(limit);
}
