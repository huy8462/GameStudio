// Sự kiện SSE qua bảng events_outbox (IF-WEB-02, TBL-WEB-15, PSC-WEB-15) và thông báo trong web (FR-WEB-50, TBL-WEB-27,
// PSC-WEB-11: gộp cùng group_key chưa đọc trong 5 phút). T-0074. Hub SSE đọc bảng theo id tăng dần (CR-14: thăm dò 1 s
// thay LISTEN/NOTIFY để chạy được cả PGlite; máy chủ ≤ 20 người).
import { and, desc, eq, gt, inArray, isNull, lt, sql } from 'drizzle-orm';

import type { Db } from '../db/client.js';
import { eventsOutbox, gameStatusCache, notifications } from '../db/schema.js';
import type { AppDeps } from '../deps.js';

export type Channel = `game:${string}` | `user:${string}` | `job:${string}`;

export async function emit(db: Db, channel: Channel, type: string, payload: unknown, at?: Date): Promise<void> {
  await db.insert(eventsOutbox).values({ channel, type, payload: payload ?? {}, ...(at ? { at } : {}) });
}

export async function readEvents(
  db: Db,
  channels: readonly string[],
  afterId: number,
  limit = 200,
): Promise<{ id: number; channel: string; type: string; payload: unknown }[]> {
  if (channels.length === 0) return [];
  return db
    .select({
      id: eventsOutbox.id,
      channel: eventsOutbox.channel,
      type: eventsOutbox.type,
      payload: eventsOutbox.payload,
    })
    .from(eventsOutbox)
    .where(and(inArray(eventsOutbox.channel, [...channels]), gt(eventsOutbox.id, afterId)))
    .orderBy(eventsOutbox.id)
    .limit(limit);
}

export async function lastEventId(db: Db): Promise<number> {
  const r = await db.select({ id: eventsOutbox.id }).from(eventsOutbox).orderBy(desc(eventsOutbox.id)).limit(1);
  return r[0]?.id ?? 0;
}

/** Dọn sự kiện > 1 giờ (TBL-WEB-15). */
export async function pruneEvents(d: AppDeps): Promise<void> {
  await d.db.delete(eventsOutbox).where(lt(eventsOutbox.at, new Date(d.now() - 3600_000)));
}

/** Xoá đệm tiến độ và báo SSE status.changed (PSC-WEB-19 invalidate). */
export async function invalidateStatus(db: Db, gameId: string): Promise<void> {
  await db.delete(gameStatusCache).where(eq(gameStatusCache.gameId, gameId));
  await emit(db, `game:${gameId}`, 'status.changed', {});
}

export interface NotifyInput {
  userId: string;
  kind:
    | 'job_done'
    | 'job_failed'
    | 'shared'
    | 'asset_review'
    | 'quota_warn'
    | 'quota_block'
    | 'admin_job'
    | 'moderation'
    | 'owner_transfer';
  gameId?: string | null;
  payload: Record<string, unknown>;
  groupKey: string;
}

/** PSC-WEB-11: tin cùng group_key chưa đọc trong 5 phút thì tăng count thay vì thêm. */
export async function notify(d: AppDeps, n: NotifyInput): Promise<void> {
  const now = new Date(d.now());
  const recent = await d.db
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, n.userId),
        eq(notifications.groupKey, n.groupKey),
        isNull(notifications.readAt),
        gt(notifications.createdAt, new Date(d.now() - 5 * 60_000)),
      ),
    )
    .limit(1);
  if (recent[0])
    await d.db
      .update(notifications)
      .set({ count: sql`${notifications.count} + 1`, payload: n.payload })
      .where(eq(notifications.id, recent[0].id));
  else
    await d.db.insert(notifications).values({
      id: d.newId(),
      userId: n.userId,
      kind: n.kind,
      gameId: n.gameId ?? null,
      payload: n.payload,
      groupKey: n.groupKey,
      createdAt: now,
    });
  await emit(d.db, `user:${n.userId}`, 'notification', { kind: n.kind });
}
