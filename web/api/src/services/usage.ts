// Ghi sử dụng AI (FR-WEB-42, TBL-WEB-21; CR-13): lời gọi Claude Code qua cầu nối ghi service 'claude-code', self_paid
// (chi phí thuộc tài khoản của người dùng, ADR-035, chỉ để thống kê); Gemini/ElevenLabs do ai-gateway ghi.
import { and, gte, lte, sql } from 'drizzle-orm';

import type { RelayUsage } from '@gamestudio/web-shared';

import { usageRecords } from '../db/schema.js';
import type { AppDeps } from '../deps.js';

/** Ngày theo Asia/Ho_Chi_Minh (UTC+7, không giờ mùa hè). */
export const vnDay = (ms: number): string => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

const clampInt = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), 2 ** 31 - 1) : 0;

export async function recordBridgeUsage(
  d: AppDeps,
  r: { userId: string; gameId: string | null; task: string; usage: RelayUsage | undefined },
): Promise<void> {
  const u = r.usage;
  const cost =
    typeof u?.costUsd === 'number' && Number.isFinite(u.costUsd) && u.costUsd >= 0 ? Math.min(u.costUsd, 1000) : 0;
  await d.db.insert(usageRecords).values({
    id: d.newId(),
    at: new Date(d.now()),
    day: vnDay(d.now()),
    userId: r.userId,
    gameId: r.gameId,
    task: r.task.slice(0, 40),
    service: 'claude-code',
    model: typeof u?.model === 'string' ? u.model.slice(0, 80) : 'unknown',
    inTokens: clampInt(u?.inTokens),
    outTokens: clampInt(u?.outTokens),
    cacheReadTokens: clampInt(u?.cacheReadTokens),
    cacheWriteTokens: clampInt(u?.cacheWriteTokens),
    costUsd: cost.toFixed(6),
    selfPaid: true,
  });
}

export type UsageGroup = 'day' | 'user' | 'game' | 'task' | 'service';

/** EP-WEB-36: tổng theo nhóm trong khoảng ngày (bao gồm hai đầu). */
export async function usageReport(d: AppDeps, from: string, to: string, groupBy: UsageGroup) {
  const col = {
    day: usageRecords.day,
    user: usageRecords.userId,
    game: usageRecords.gameId,
    task: usageRecords.task,
    service: usageRecords.service,
  }[groupBy];
  const rows = await d.db
    .select({
      key: col,
      calls: sql<number>`count(*)::int`,
      inTokens: sql<number>`coalesce(sum(${usageRecords.inTokens}),0)::int`,
      outTokens: sql<number>`coalesce(sum(${usageRecords.outTokens}),0)::int`,
      costUsd: sql<string>`coalesce(sum(${usageRecords.costUsd}),0)::text`,
      selfPaidUsd: sql<string>`coalesce(sum(case when ${usageRecords.selfPaid} then ${usageRecords.costUsd} else 0 end),0)::text`,
    })
    .from(usageRecords)
    .where(and(gte(usageRecords.day, from), lte(usageRecords.day, to)))
    .groupBy(col)
    .orderBy(col);
  return rows.map((r) => ({ ...r, key: r.key ?? '', costUsd: Number(r.costUsd), selfPaidUsd: Number(r.selfPaidUsd) }));
}
