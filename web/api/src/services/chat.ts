// Chat theo game (FR-WEB-10, FR-WEB-11; EP-WEB-10, 11; PSC-WEB-08 rút gọn; CR-13 relay qua cầu nối).
// W1: hỏi đáp về game qua cầu nối. W3 (T-0083): ngữ cảnh selectContext ≤ 90k ký tự; yêu cầu sửa → đề xuất thay đổi
// (change_proposals, DDD-01 PSC-INT-07), câu hỏi trả lời từ dữ liệu bản hiện tại, không tạo đề xuất (FR-WEB-13).
import { and, desc, eq, lt, sql } from 'drizzle-orm';

import {
  PROPOSE_OUTPUT_SCHEMA,
  PROPOSE_PROMPT_VERSION,
  PROPOSE_SYSTEM,
  selectContext,
  validateOutput,
  type ProposeOutput,
} from '@gamestudio/intake';
import {
  AppError,
  RELAY_SCHEMA,
  type ChatMessage,
  type ChatReply,
  type Page,
  type ProposalView,
  type RelayRequest,
  type RelayResult,
} from '@gamestudio/web-shared';

import { chatMessages, relayCalls } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { GameRow, SessionUser } from '../http/types.js';
import { readData } from './games.js';
import { saveProposal } from './proposals.js';
import { recordBridgeUsage } from './usage.js';

export const MAX_CHAT = 4000;
export const CHAT_PROMPT_VERSION = PROPOSE_PROMPT_VERSION;

/** W3 (T-0083): một lời gọi vừa phân loại vừa đề xuất (CR-15 mục 3); câu hỏi trả lời từ dữ liệu (FR-WEB-13). */
export const CHAT_OUTPUT_SCHEMA = PROPOSE_OUTPUT_SCHEMA;

const toView = (r: typeof chatMessages.$inferSelect): ChatMessage => ({
  id: r.id,
  gameId: r.gameId,
  intakeId: r.intakeId,
  authorId: r.authorId,
  kind: r.kind,
  body: r.body,
  refId: r.refId,
  createdAt: r.createdAt.toISOString(),
});

/** EP-WEB-11: cuộn ngược theo id (ULID tăng dần), tìm trong lịch sử qua tsv. */
export async function listChat(
  d: AppDeps,
  where: { gameId: string } | { intakeId: string },
  q: { before?: string; q?: string; limit?: number },
): Promise<Page<ChatMessage>> {
  const limit = Math.min(Math.max(q.limit ?? 50, 1), 100);
  const cond = ['gameId' in where ? eq(chatMessages.gameId, where.gameId) : eq(chatMessages.intakeId, where.intakeId)];
  if (q.before) cond.push(lt(chatMessages.id, q.before));
  if (q.q && q.q.trim())
    cond.push(sql`${chatMessages.tsv} @@ plainto_tsquery('simple', lower(${q.q.trim().slice(0, 200)}))`);
  const rows = await d.db
    .select()
    .from(chatMessages)
    .where(and(...cond))
    .orderBy(desc(chatMessages.id))
    .limit(limit + 1);
  const items = rows.slice(0, limit).map(toView);
  const last = items.at(-1);
  return rows.length > limit && last ? { items, next: last.id } : { items };
}

export async function postChat(d: AppDeps, u: SessionUser, g: GameRow, text: string): Promise<ChatReply> {
  const t = typeof text === 'string' ? text.trim() : '';
  if (t.length < 1 || t.length > MAX_CHAT)
    throw new AppError('ERR-GEN-400', { chiTiet: `tin nhắn 1–${MAX_CHAT} ký tự` }, '/text');
  const id = d.newId();
  const row = {
    id,
    gameId: g.id,
    intakeId: null,
    authorId: u.id,
    kind: 'user' as const,
    body: t,
    refId: null,
    createdAt: new Date(d.now()),
  };
  await d.db.insert(chatMessages).values(row);
  const head = await readData(d, g.id);
  const ctx = selectContext(head.data, t);
  const request: RelayRequest = {
    schema: RELAY_SCHEMA,
    n: 1,
    task: 'propose',
    system: PROPOSE_SYSTEM,
    messages: [
      {
        role: 'user',
        content: `Dữ liệu game "${g.name}" (phiên bản ${head.version}):\n${ctx}\n\nTin nhắn:\n${t}`,
      },
    ],
    outputSchema: CHAT_OUTPUT_SCHEMA,
    maxOutputTokens: 6000,
    promptVersion: CHAT_PROMPT_VERSION,
  };
  await d.db
    .insert(relayCalls)
    .values({ scope: `chat:${id}`, n: 1, ownerId: u.id, request, meta: { baseVersion: head.version } });
  return { message: toView({ ...row, tsv: '' }), pending: request, relayId: id };
}

/** EP-WEB-58 (CR-13): kết quả cầu nối cho tin chat đang chờ. */
export async function relayChat(
  d: AppDeps,
  u: SessionUser,
  g: GameRow,
  msgId: string,
  body: RelayResult,
): Promise<ChatReply> {
  const scope = `chat:${msgId}`;
  const pend = (
    await d.db
      .select()
      .from(relayCalls)
      .where(and(eq(relayCalls.scope, scope), eq(relayCalls.n, 1)))
  )[0];
  if (!pend || pend.ownerId !== u.id || pend.response !== null) throw new AppError('ERR-BRG-04');
  const errors = validateOutput(CHAT_OUTPUT_SCHEMA, body?.data);
  if (errors.length > 0)
    throw new AppError('ERR-BRG-03', { chiTiet: errors.map((e) => `${e.instancePath} ${e.message}`).join('; ') });
  const out = body.data as ProposeOutput;
  await d.db
    .update(relayCalls)
    .set({ response: out, answeredAt: new Date(d.now()) })
    .where(and(eq(relayCalls.scope, scope), eq(relayCalls.n, 1)));
  await recordBridgeUsage(d, { userId: u.id, gameId: g.id, task: 'propose', usage: body.usage });
  const reply = out.text;
  const row = {
    id: d.newId(),
    gameId: g.id,
    intakeId: null,
    authorId: null,
    kind: 'ai' as const,
    body: reply,
    refId: msgId,
    createdAt: new Date(d.now()),
  };
  await d.db.insert(chatMessages).values(row);
  const msg = (await d.db.select().from(chatMessages).where(eq(chatMessages.id, msgId)))[0];
  if (!msg) throw new AppError('ERR-GEN-404');
  // FR-INT-23, FR-WEB-12: yêu cầu sửa có thao tác → thẻ đề xuất ChoDuyet (không áp gì trước khi Duyệt).
  let proposal: ProposalView | undefined;
  if (out.kind === 'change' && (out.ops?.length ?? 0) > 0) {
    const base = (pend.meta as { baseVersion?: number } | null)?.baseVersion ?? (await readData(d, g.id)).version;
    proposal = await saveProposal(d, u, g, { msgId, task: 'propose', request: msg.body, baseVersion: base, out });
  }
  return { message: toView(msg), reply: toView({ ...row, tsv: '' }), ...(proposal ? { proposal } : {}) };
}
