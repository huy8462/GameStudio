// Xác nhận brief suy ngược cho game đã nhập (FR-INT-32, FR-WEB-67; T-0092): brief nối vào game có sẵn (n kế tiếp,
// DaXacNhan), không tạo game mới. Phiên suy ngược bắt đầu ở intake.ts startReverse (cùng cơ chế cầu nối CR-13).
import { desc, eq } from 'drizzle-orm';

import { confirm } from '@gamestudio/intake';
import { AppError } from '@gamestudio/web-shared';

import { briefVersions, chatMessages, intakeSessions } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { SessionUser } from '../http/types.js';
import { audit } from './audit.js';
import { replay, type Row, type StoredInput } from './intake-replay.js';

export async function confirmReverse(
  d: AppDeps,
  u: SessionUser,
  row: Row,
  ctx: { ip: string; requestId: string },
): Promise<{ gameId: string; version: 1 }> {
  const gameId = (row.input as StoredInput).reverse?.gameId ?? '';
  const { r, deps } = await replay(d, row);
  if (!r.ok || r.value.session.status !== 'ChoXacNhan') throw new AppError('ERR-INT-08');
  const c = await confirm(row.id, deps);
  if (!c.ok || !c.value.session.bundle) throw new AppError('ERR-INT-08');
  const b = c.value.session.bundle;
  const brief = (b.files['brief/v1/brief.json'] ?? {}) as object;
  const md = b.files['brief/v1/game-brief.md'];
  await d.db.transaction(async (tx) => {
    const last = (
      await tx
        .select({ n: briefVersions.n })
        .from(briefVersions)
        .where(eq(briefVersions.gameId, gameId))
        .orderBy(desc(briefVersions.n))
        .limit(1)
    )[0];
    if (last) await tx.update(briefVersions).set({ status: 'ThayThe' }).where(eq(briefVersions.gameId, gameId));
    await tx.insert(briefVersions).values({
      gameId,
      n: (last?.n ?? 0) + 1,
      brief,
      briefMd: typeof md === 'string' ? md : '',
      status: 'DaXacNhan',
      confirmedBy: u.id,
      confirmedAt: new Date(d.now()),
    });
    await tx
      .update(intakeSessions)
      .set({ status: 'DaXacNhan', gameId, state: { sessionId: row.id, status: 'DaXacNhan', gameId } })
      .where(eq(intakeSessions.id, row.id));
    await tx.update(chatMessages).set({ gameId }).where(eq(chatMessages.intakeId, row.id));
  });
  await audit(d, {
    userId: u.id,
    action: 'brief_confirm',
    objectType: 'game',
    objectId: gameId,
    after: { reverse: true },
    ...ctx,
  });
  return { gameId, version: 1 };
}
