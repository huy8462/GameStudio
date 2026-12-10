// Tiếp nhận mô tả qua web (FR-WEB-11, SRS-01 qua web; EP-WEB-04…06, 56; TBL-WEB-09, 10; CR-13 EP-WEB-57 relay).
// Mỗi yêu cầu PHÁT LẠI phiên như `engine new-game` (analyze + các lượt trả lời) với RelayLlmClient đọc kết quả đã nhận
// từ cầu nối; thiếu kết quả lời gọi n → lưu relay_calls(n, request) và trả `pending` cho trình duyệt. Máy chủ không gọi
// Claude (ADR-035). Kết quả bị kiểm outputSchema ở RelayLlmClient trước khi dùng.
import { and, asc, eq } from 'drizzle-orm';

import { confirm, type Answers } from '@gamestudio/intake';
import { AppError, type IntakeStepView, type RelayRequest, type RelayResult } from '@gamestudio/web-shared';

import { briefVersions, chatMessages, intakeSessions, relayCalls } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { SessionUser } from '../http/types.js';
import { audit } from './audit.js';
import { createGame, freeGameId, loadGame } from './games.js';
import { createJob } from './jobs.js';
import { checkGameQuota } from './quota.js';
import {
  replay,
  scopeOf,
  viewOf,
  type IntakeImageIn,
  type Round,
  type Row,
  type StoredInput,
} from './intake-replay.js';
import { confirmReverse } from './intake-reverse.js';
import { readHead } from './versions.js';
import { recordBridgeUsage } from './usage.js';
import type { Ctx } from './users.js';

export type { IntakeImageIn };

const MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
export const MAX_TEXT = 8000;

async function loadOwned(d: AppDeps, u: SessionUser, sid: string): Promise<Row> {
  const r = (await d.db.select().from(intakeSessions).where(eq(intakeSessions.id, sid)).limit(1))[0];
  if (!r || r.ownerId !== u.id) throw new AppError('ERR-GEN-404');
  return r;
}

async function say(
  d: AppDeps,
  sid: string,
  gameId: string | null,
  kind: 'user' | 'ai' | 'system',
  body: string,
  authorId: string | null,
): Promise<void> {
  await d.db
    .insert(chatMessages)
    .values({ id: d.newId(), intakeId: sid, gameId, authorId, kind, body, createdAt: new Date(d.now()) });
}

/** Phát lại và lưu trạng thái; báo vào chat khi tới điểm dừng không phải chờ cầu nối. */
async function step(d: AppDeps, row: Row, u: SessionUser): Promise<IntakeStepView> {
  const { r } = await replay(d, row);
  let view: IntakeStepView;
  if (!r.ok && r.error.code === 'HANDOFF_PENDING') {
    const det = r.error.detail as { n: number; request: RelayRequest };
    await d.db
      .insert(relayCalls)
      .values({ scope: scopeOf(row.id), n: det.n, ownerId: u.id, request: det.request })
      .onConflictDoNothing();
    view = { sessionId: row.id, status: 'ChoCauNoi', pending: det.request };
  } else if (!r.ok && r.error.code === 'HANDOFF_INVALID') {
    const n = (r.error.detail as { n: number }).n;
    await d.db
      .update(relayCalls)
      .set({ response: null, answeredAt: null })
      .where(and(eq(relayCalls.scope, scopeOf(row.id)), eq(relayCalls.n, n)));
    const req = (
      await d.db
        .select()
        .from(relayCalls)
        .where(and(eq(relayCalls.scope, scopeOf(row.id)), eq(relayCalls.n, n)))
    )[0];
    throw new AppError('ERR-BRG-03', {
      chiTiet: r.error.message.slice(0, 300),
      ...(req ? { pending: req.request } : {}),
    });
  } else if (!r.ok) {
    view = { sessionId: row.id, status: 'Loi', error: { code: r.error.code, message: r.error.message } };
  } else view = viewOf(row.id, r.value.session, r.value.questions);
  await d.db
    .update(intakeSessions)
    .set({ status: view.status, state: view, updatedAt: new Date(d.now()) })
    .where(eq(intakeSessions.id, row.id));
  if (view.status === 'ChoTraLoi')
    await say(
      d,
      row.id,
      null,
      'ai',
      `Cần làm rõ ${view.questions?.length ?? 0} câu:\n${(view.questions ?? []).map((q, i) => `${i + 1}. ${q.text}`).join('\n')}`,
      null,
    );
  if (view.status === 'ChoXacNhan')
    await say(d, row.id, null, 'ai', 'Brief đã sẵn sàng. Xem lại rồi bấm Xác nhận để tạo game.', null);
  if (view.status === 'Loi') await say(d, row.id, null, 'system', `Lỗi tiếp nhận: ${view.error?.message ?? ''}`, null);
  return view;
}

export async function startIntake(
  d: AppDeps,
  u: SessionUser,
  body: { text: string; images?: IntakeImageIn[]; language?: 'vi' | 'en' },
): Promise<IntakeStepView> {
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (text.length < 1 || text.length > MAX_TEXT)
    throw new AppError('ERR-GEN-400', { chiTiet: `mô tả 1–${MAX_TEXT} ký tự` }, '/text');
  const images = body.images ?? [];
  if (images.length > 5) throw new AppError('ERR-WEB-12');
  for (const i of images)
    if (
      !MIMES.has(i.mime) ||
      typeof i.base64 !== 'string' ||
      i.base64.length > 14_000_000 ||
      !/^[\w.-]{1,80}$/.test(i.name)
    )
      throw new AppError('ERR-WEB-12');
  const id = d.newId();
  const input: StoredInput = { description: text, language: body.language ?? 'vi', images };
  await d.db.insert(intakeSessions).values({
    id,
    ownerId: u.id,
    status: 'ChoCauNoi',
    input,
    rounds: [],
    createdAt: new Date(d.now()),
    updatedAt: new Date(d.now()),
  });
  await say(d, id, null, 'user', text, u.id);
  const row = (await d.db.select().from(intakeSessions).where(eq(intakeSessions.id, id)))[0] as Row;
  return step(d, row, u);
}

/** FR-INT-32 / FR-WEB-67: suy brief nháp từ dữ liệu game (game nhập chưa có brief) qua cầu nối Claude Code. */
export async function startReverse(d: AppDeps, u: SessionUser, gameId: string): Promise<IntakeStepView> {
  const head = await readHead(d.db, gameId);
  const id = d.newId();
  const input: StoredInput = {
    description: `Suy brief cho ${gameId}`,
    language: 'vi',
    images: [],
    reverse: { gameId, data: head.data },
  };
  await d.db.insert(intakeSessions).values({
    id,
    ownerId: u.id,
    status: 'ChoCauNoi',
    input,
    rounds: [],
    createdAt: new Date(d.now()),
    updatedAt: new Date(d.now()),
  });
  await say(d, id, gameId, 'system', 'Suy brief nháp từ dữ liệu game (cần cầu nối Claude Code).', u.id);
  const row = (await d.db.select().from(intakeSessions).where(eq(intakeSessions.id, id)))[0] as Row;
  return step(d, row, u);
}

export async function answerIntake(
  d: AppDeps,
  u: SessionUser,
  sid: string,
  body: { answers?: Answers | null; useDefaults?: boolean },
): Promise<IntakeStepView> {
  const row = await loadOwned(d, u, sid);
  if (row.status !== 'ChoTraLoi') throw new AppError('ERR-GEN-400', { chiTiet: 'phiên không chờ trả lời' });
  const round: Round = { answers: body.answers ?? {}, useDefaults: body.useDefaults === true };
  const rounds = [...(row.rounds as Round[]), round];
  await d.db.update(intakeSessions).set({ rounds }).where(eq(intakeSessions.id, sid));
  const summary = Object.values(round.answers)
    .map((a) => (typeof a === 'string' ? a : a.text))
    .join('; ');
  await say(d, sid, null, 'user', round.useDefaults ? `Dùng mặc định. ${summary}`.trim() : summary || '(bỏ qua)', u.id);
  return step(d, { ...row, rounds }, u);
}

/** EP-WEB-57 (CR-13): trình duyệt gửi kết quả cầu nối cho lời gọi đang chờ. */
export async function relayIntake(d: AppDeps, u: SessionUser, sid: string, body: RelayResult): Promise<IntakeStepView> {
  const row = await loadOwned(d, u, sid);
  const n = Number(body?.n);
  const pend = (
    await d.db
      .select()
      .from(relayCalls)
      .where(and(eq(relayCalls.scope, scopeOf(sid)), eq(relayCalls.n, n)))
  )[0];
  if (!pend || pend.response !== null) throw new AppError('ERR-BRG-04');
  await d.db
    .update(relayCalls)
    .set({ response: body.data ?? null, answeredAt: new Date(d.now()) })
    .where(and(eq(relayCalls.scope, scopeOf(sid)), eq(relayCalls.n, n)));
  await recordBridgeUsage(d, {
    userId: u.id,
    gameId: row.gameId,
    task: (pend.request as RelayRequest).task,
    usage: body.usage,
  });
  return step(d, row, u);
}

export async function getIntake(d: AppDeps, u: SessionUser, sid: string): Promise<IntakeStepView> {
  const row = await loadOwned(d, u, sid);
  return (row.state as IntakeStepView | null) ?? { sessionId: sid, status: 'ChoCauNoi' };
}

export async function listOpenIntakes(d: AppDeps, u: SessionUser) {
  const rows = await d.db
    .select()
    .from(intakeSessions)
    .where(eq(intakeSessions.ownerId, u.id))
    .orderBy(asc(intakeSessions.createdAt));
  return rows
    .filter((r) => r.status !== 'DaXacNhan')
    .map((r) => ({
      sessionId: r.id,
      status: r.status,
      description: (r.input as StoredInput).description.slice(0, 120),
      updatedAt: r.updatedAt.toISOString(),
    }));
}

function firstZone(data: Record<string, unknown>): string | undefined {
  const zones = (data['world.json'] as { zones?: { id?: unknown }[] } | undefined)?.zones;
  const ids = Array.isArray(zones) ? zones.map((z) => z.id).filter((x): x is string => typeof x === 'string') : [];
  return ids.sort()[0];
}

/** EP-WEB-06: xác nhận brief → tạo game v1 + brief v1 DaXacNhan; chủ game là người gọi. */
export async function confirmIntake(
  d: AppDeps,
  u: SessionUser,
  sid: string,
  ctx: Ctx,
): Promise<{ gameId: string; version: 1; fastJobId?: string }> {
  const row = await loadOwned(d, u, sid);
  if (row.status !== 'ChoXacNhan') throw new AppError('ERR-INT-08');
  if ((row.input as StoredInput).reverse) return confirmReverse(d, u, row, ctx);
  await checkGameQuota(d, u.id);
  const { r, deps } = await replay(d, row);
  if (!r.ok || r.value.session.status !== 'ChoXacNhan') throw new AppError('ERR-INT-08');
  const c = await confirm(sid, deps);
  if (!c.ok || !c.value.session.bundle) throw new AppError('ERR-INT-08');
  const b = c.value.session.bundle;
  const data = Object.fromEntries(
    Object.entries(b.files)
      .filter(([k]) => k.startsWith('data/'))
      .map(([k, v]) => [k.slice(5), v]),
  );
  const gameJson = data['game.json'] as { title?: unknown } | undefined;
  const brief = b.files['brief/v1/brief.json'] as object;
  const md = b.files['brief/v1/game-brief.md'];
  const gameId = await d.db.transaction(async (tx) => {
    const id = await freeGameId(tx as never, b.gameId);
    await createGame(tx as never, d, u.id, {
      id,
      name: typeof gameJson?.title === 'string' ? gameJson.title : id,
      data,
      source: 'chat',
      summary: 'Tạo từ mô tả (brief v1)',
    });
    await tx.insert(briefVersions).values({
      gameId: id,
      n: 1,
      brief,
      briefMd: typeof md === 'string' ? md : '',
      status: 'DaXacNhan',
      confirmedBy: u.id,
      confirmedAt: new Date(d.now()),
    });
    await tx
      .update(intakeSessions)
      .set({ status: 'DaXacNhan', gameId: id, state: { sessionId: sid, status: 'DaXacNhan', gameId: id } })
      .where(eq(intakeSessions.id, sid));
    await tx.update(chatMessages).set({ gameId: id }).where(eq(chatMessages.intakeId, sid));
    return id;
  });
  await say(d, sid, gameId, 'system', `Đã tạo game ${gameId} (phiên bản 1).`, null);
  await audit(d, { userId: u.id, action: 'game_create', objectType: 'game', objectId: gameId, ...ctx });
  // Đường nhanh "bản chơi đầu tiên" (PSC-WEB-03 bước 5, NFR-WEB-08): build zone đầu, tier vua, bỏ bake, ưu tiên cao nhất.
  const zone = firstZone(data);
  const g = (await loadGame(d.db, gameId, u.id))?.game;
  if (!zone || !g) return { gameId, version: 1 };
  try {
    const fast = await createJob(d, u, g, 'build', { fast: true, params: { zone, tier: 'vua', skipBake: true } });
    return { gameId, version: 1, fastJobId: fast.job.id };
  } catch {
    return { gameId, version: 1 }; // hết hạn mức job: game vẫn tạo, người dùng build sau
  }
}
