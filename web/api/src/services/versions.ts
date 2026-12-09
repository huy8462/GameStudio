// Phiên bản dữ liệu game (MOD-WEB-13; FR-WEB-31…33, AC-08-08; PSC-WEB-04 bước ghi, PSC-WEB-07; TBL-WEB-05, 06). T-0076.
// Mốc bất biến: kind 'full' (mốc 1, mỗi 20 mốc, hoặc patch dồn > 256 KB) giữ toàn bộ dữ liệu, kind 'patch' giữ ops.
// Lệch CR-14: mốc full nằm trong cột jsonb (PostgreSQL tự nén TOAST) thay vì zstd ở kho đối tượng. Gộp mốc 60 s: data-write.ts (W3).
import { and, desc, eq, lt, lte } from 'drizzle-orm';

import { applyPatch, canonicalize, dataHash, type Json, type JsonPatchOp } from '@gamestudio/schema';
import { AppError } from '@gamestudio/web-shared';

import type { Db } from '../db/client.js';
import { gameHeads, games, gameVersions } from '../db/schema.js';
import { emit, invalidateStatus } from './events.js';

export type VersionSource = 'chat' | 'editor' | 'json' | 'restore' | 'import' | 'upgrade';
type Data = Record<string, unknown>;

const FULL_EVERY = 20;
const FULL_AFTER_BYTES = 256 * 1024;

export interface WriteInput {
  gameId: string;
  authorId: string | null;
  at: Date;
  source: VersionSource;
  summary: string;
  data: Data;
  /** Ops từ bản trước (null khi tạo mốc 1). */
  patch: JsonPatchOp[] | null;
  /** Trường thêm cho sự kiện data.version (W3: impact, ops áp nóng, authorId; PSC-WEB-13). */
  event?: Record<string, unknown>;
}

/** Ghi mốc mới + game_heads + games.current_version; phát data.version; xoá đệm tiến độ. Gọi trong transaction. */
export async function writeVersion(tx: Db, i: WriteInput): Promise<{ version: number; dataHash: string }> {
  const head = (await tx.select().from(gameHeads).where(eq(gameHeads.gameId, i.gameId)).for('update'))[0];
  const n = (head?.version ?? 0) + 1;
  const hash = dataHash(i.data);
  const bytes = canonicalize(i.data as Json).length;
  const patchBytes = i.patch ? canonicalize(i.patch as unknown as Json).length : 0;
  const sinceFull = (head?.patchBytesSinceFull ?? 0) + patchBytes;
  const full = !head || !i.patch || n % FULL_EVERY === 0 || sinceFull > FULL_AFTER_BYTES;
  await tx.insert(gameVersions).values({
    gameId: i.gameId,
    n,
    authorId: i.authorId,
    at: i.at,
    source: i.source,
    summary: i.summary.slice(0, 200),
    dataHash: hash,
    kind: full ? 'full' : 'patch',
    data: full ? i.data : null,
    patch: full ? null : i.patch,
    patchBytes,
    prevN: head?.version ?? null,
  });
  const row = { version: n, data: i.data, dataHash: hash, bytes, patchBytesSinceFull: full ? 0 : sinceFull };
  if (head) await tx.update(gameHeads).set(row).where(eq(gameHeads.gameId, i.gameId));
  else await tx.insert(gameHeads).values({ gameId: i.gameId, ...row });
  await tx.update(games).set({ currentVersion: n, updatedAt: i.at }).where(eq(games.id, i.gameId));
  await emit(tx, `game:${i.gameId}`, 'data.version', {
    version: n,
    source: i.source,
    authorId: i.authorId,
    ...i.event,
  });
  await invalidateStatus(tx, i.gameId);
  return { version: n, dataHash: hash };
}

export async function readHead(db: Db, gameId: string): Promise<{ version: number; dataHash: string; data: Data }> {
  const h = (await db.select().from(gameHeads).where(eq(gameHeads.gameId, gameId)))[0];
  if (!h) throw new AppError('ERR-GEN-404');
  return { version: h.version, dataHash: h.dataHash, data: h.data as Data };
}

/** PSC-WEB-07 readVersion: mốc full gần nhất ≤ n rồi áp patch; kiểm data_hash. */
export async function readVersion(
  db: Db,
  gameId: string,
  n?: number,
): Promise<{ version: number; dataHash: string; data: Data }> {
  const head = await readHead(db, gameId);
  if (n === undefined || n === head.version) return head;
  const target = (
    await db
      .select({ n: gameVersions.n, dataHash: gameVersions.dataHash })
      .from(gameVersions)
      .where(and(eq(gameVersions.gameId, gameId), eq(gameVersions.n, n)))
  )[0];
  if (!target) throw new AppError('ERR-GEN-404');
  const base = (
    await db
      .select()
      .from(gameVersions)
      .where(and(eq(gameVersions.gameId, gameId), eq(gameVersions.kind, 'full'), lte(gameVersions.n, n)))
      .orderBy(desc(gameVersions.n))
      .limit(1)
  )[0];
  if (!base?.data) throw new Error('version_corrupt: thiếu mốc full');
  let data = base.data as Json;
  if (base.n < n) {
    const steps = await db
      .select({ n: gameVersions.n, patch: gameVersions.patch, data: gameVersions.data, kind: gameVersions.kind })
      .from(gameVersions)
      .where(and(eq(gameVersions.gameId, gameId), lte(gameVersions.n, n)))
      .orderBy(gameVersions.n);
    for (const s of steps) {
      if (s.n <= base.n) continue;
      if (s.kind === 'full') data = s.data as Json;
      else {
        const r = applyPatch(data, (s.patch ?? []) as JsonPatchOp[]);
        if (!r.ok) throw new Error(`version_corrupt: patch mốc ${s.n}`);
        data = r.value.doc;
      }
    }
  }
  if (dataHash(data as Data) !== target.dataHash) throw new Error(`version_corrupt: hash mốc ${n}`);
  return { version: n, dataHash: target.dataHash, data: data as Data };
}

export interface VersionView {
  n: number;
  authorId: string | null;
  at: string;
  source: VersionSource;
  summary: string;
  dataHash: string;
  name: string | null;
  starred: boolean;
}

export async function listVersions(
  db: Db,
  gameId: string,
  before?: number,
  limit = 50,
): Promise<{ items: VersionView[]; next?: string }> {
  const cond = [eq(gameVersions.gameId, gameId)];
  if (before !== undefined && Number.isFinite(before)) cond.push(lt(gameVersions.n, before));
  const rows = await db
    .select({
      n: gameVersions.n,
      authorId: gameVersions.authorId,
      at: gameVersions.at,
      source: gameVersions.source,
      summary: gameVersions.summary,
      dataHash: gameVersions.dataHash,
      name: gameVersions.name,
      starred: gameVersions.starred,
    })
    .from(gameVersions)
    .where(and(...cond))
    .orderBy(desc(gameVersions.n))
    .limit(limit + 1);
  const items = rows.slice(0, limit).map((r) => ({ ...r, at: r.at.toISOString() }));
  const last = items.at(-1);
  return rows.length > limit && last ? { items, next: String(last.n) } : { items };
}

/** FR-WEB-33: đặt tên / gắn sao (chỉ hai cột này được đổi trên mốc). */
export async function markVersion(
  db: Db,
  gameId: string,
  n: number,
  p: { name?: string | null; starred?: boolean },
): Promise<void> {
  if (typeof p.name === 'string' && p.name.length > 80)
    throw new AppError('ERR-GEN-400', { chiTiet: 'tên ≤ 80 ký tự' }, '/name');
  const set = {
    ...(p.name !== undefined ? { name: p.name === null || p.name.trim() === '' ? null : p.name.trim() } : {}),
    ...(typeof p.starred === 'boolean' ? { starred: p.starred } : {}),
  };
  if (Object.keys(set).length === 0) throw new AppError('ERR-GEN-400', { chiTiet: 'cần name hoặc starred' });
  const r = await db
    .update(gameVersions)
    .set(set)
    .where(and(eq(gameVersions.gameId, gameId), eq(gameVersions.n, n)))
    .returning({ n: gameVersions.n });
  if (r.length === 0) throw new AppError('ERR-GEN-404');
}

/** Patch đưa `from` thành `to` theo từng tệp cấp đầu (dùng cho khôi phục, nhập vào game có sẵn). */
export function filePatch(from: Data, to: Data): JsonPatchOp[] {
  const ops: JsonPatchOp[] = [];
  const esc = (k: string) => k.replace(/~/g, '~0').replace(/\//g, '~1');
  for (const k of Object.keys(from)) if (!(k in to)) ops.push({ op: 'remove', path: `/${esc(k)}` });
  for (const [k, v] of Object.entries(to)) {
    if (!(k in from)) ops.push({ op: 'add', path: `/${esc(k)}`, value: v });
    else if (canonicalize(from[k] as Json) !== canonicalize(v as Json))
      ops.push({ op: 'replace', path: `/${esc(k)}`, value: v });
  }
  return ops;
}

/** FR-WEB-32, AC-08-08: khôi phục = mốc MỚI có nội dung mốc cũ; lịch sử giữ nguyên. */
export async function restoreVersion(
  db: Db,
  gameId: string,
  n: number,
  userId: string,
  at: Date,
): Promise<{ version: number; dataHash: string }> {
  const old = await readVersion(db, gameId, n);
  return db.transaction(async (tx) => {
    const head = await readHead(tx as unknown as Db, gameId);
    const patch = filePatch(head.data, old.data);
    if (patch.length === 0) throw new AppError('ERR-GEN-400', { chiTiet: `mốc #${n} trùng bản hiện tại` });
    return writeVersion(tx as unknown as Db, {
      gameId,
      authorId: userId,
      at,
      source: 'restore',
      summary: `Khôi phục #${n}`,
      data: old.data,
      patch,
    });
  });
}
