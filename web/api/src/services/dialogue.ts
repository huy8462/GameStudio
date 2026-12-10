// Editor hội thoại phía máy chủ (SCR-DLG-01; FR-DLG-29 kiểm ngay bằng mã bước dialogue.check, ERR-DLG-08; FR-DLG-31 AI
// viết nháp cây thoại tĩnh qua cầu nối → đề xuất thay đổi, chỉ lưu khi Duyệt). T-0083. ADR-035: không hội thoại AI.
import { and, eq } from 'drizzle-orm';

import {
  DIALOGUE_DRAFT_SYSTEM,
  PROPOSE_OUTPUT_SCHEMA,
  PROPOSE_PROMPT_VERSION,
  validateOutput,
  type ProposeOutput,
} from '@gamestudio/intake';
import { checkDialogue, itemsOf, stateSpec, type Dialogue, type Issue } from '@gamestudio/step-dialogue-check';
import { validate } from '@gamestudio/schema';
import { AppError, RELAY_SCHEMA, type ProposalView, type RelayRequest, type RelayResult } from '@gamestudio/web-shared';

import { relayCalls } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { GameRow, SessionUser } from '../http/types.js';
import { saveProposal } from './proposals.js';
import { recordBridgeUsage } from './usage.js';
import { readHead } from './versions.js';

export interface DialogueIssue {
  node: string;
  code: Issue['code'] | 'schema';
  message: string;
}

/** Kiểm một cây (đang sửa, chưa lưu) trong bối cảnh dữ liệu hiện tại của game. */
export async function checkTree(d: AppDeps, g: GameRow, tree: unknown): Promise<DialogueIssue[]> {
  const errs = validate('dialogue', tree);
  if (errs.length > 0)
    return errs.map((e) => ({
      node: e.instancePath.split('/')[2] ?? '',
      code: 'schema' as const,
      message: `${e.instancePath} ${e.message}`,
    }));
  const data = (await readHead(d.db, g.id)).data;
  const game = (data['game.json'] ?? {}) as { state?: Record<string, unknown>; features?: { dialogueMode?: string } };
  const trees = Object.entries(data)
    .filter(([f]) => f.startsWith('dialogue/'))
    .map(([, v]) => v as Dialogue);
  const t = tree as Dialogue;
  const all = [...trees.filter((x) => x.id !== t.id), t];
  return checkDialogue(t, stateSpec(game.state ?? {}, itemsOf(all)), game.features?.dialogueMode ?? 'static').map(
    (i) => ({
      node: i.node,
      code: i.code,
      message: i.message,
    }),
  );
}

export async function startDraft(
  d: AppDeps,
  u: SessionUser,
  g: GameRow,
  i: { npc: string; text: string },
): Promise<{ pending: RelayRequest; relayId: string }> {
  const text = (i.text ?? '').trim();
  if (text.length < 3 || text.length > 2000)
    throw new AppError('ERR-GEN-400', { chiTiet: 'mô tả 3–2.000 ký tự' }, '/text');
  const head = await readHead(d.db, g.id);
  const npcFile = `entities/npc/${i.npc}.json`;
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(i.npc ?? '') || !(npcFile in head.data)) throw new AppError('ERR-GEN-404');
  const npc = head.data[npcFile] as { dialogue?: string };
  const cur = npc.dialogue ? head.data[`dialogue/${npc.dialogue}.json`] : undefined;
  const state = (head.data['game.json'] as { state?: unknown } | undefined)?.state ?? {};
  const relayId = d.newId();
  const pending: RelayRequest = {
    schema: RELAY_SCHEMA,
    n: 1,
    task: 'dialogue_draft',
    system: DIALOGUE_DRAFT_SYSTEM,
    messages: [
      {
        role: 'user',
        content: [
          `NPC (${npcFile}): ${JSON.stringify(npc)}`,
          `Cây thoại hiện có: ${cur ? JSON.stringify(cur) : '(chưa có)'}`,
          `Biến trạng thái game.json.state: ${JSON.stringify(state)}`,
          `Mô tả của người dùng:\n${text}`,
        ].join('\n\n'),
      },
    ],
    outputSchema: PROPOSE_OUTPUT_SCHEMA,
    maxOutputTokens: 6000,
    promptVersion: PROPOSE_PROMPT_VERSION,
  };
  await d.db.insert(relayCalls).values({
    scope: `dlg:${relayId}`,
    n: 1,
    ownerId: u.id,
    request: pending,
    meta: { baseVersion: head.version, text, gameId: g.id },
  });
  return { pending, relayId };
}

export async function relayDraft(
  d: AppDeps,
  u: SessionUser,
  g: GameRow,
  relayId: string,
  body: RelayResult,
): Promise<ProposalView> {
  const scope = `dlg:${relayId}`;
  const pend = (
    await d.db
      .select()
      .from(relayCalls)
      .where(and(eq(relayCalls.scope, scope), eq(relayCalls.n, 1)))
  )[0];
  const meta = (pend?.meta ?? {}) as { baseVersion?: number; text?: string; gameId?: string };
  if (!pend || pend.ownerId !== u.id || pend.response !== null || meta.gameId !== g.id)
    throw new AppError('ERR-BRG-04');
  const errors = validateOutput(PROPOSE_OUTPUT_SCHEMA, body?.data);
  if (errors.length > 0)
    throw new AppError('ERR-BRG-03', { chiTiet: errors.map((e) => `${e.instancePath} ${e.message}`).join('; ') });
  await d.db
    .update(relayCalls)
    .set({ response: body.data as object, answeredAt: new Date(d.now()) })
    .where(and(eq(relayCalls.scope, scope), eq(relayCalls.n, 1)));
  await recordBridgeUsage(d, { userId: u.id, gameId: g.id, task: 'dialogue_draft', usage: body.usage });
  const out = { ...(body.data as ProposeOutput), kind: 'change' as const };
  return saveProposal(d, u, g, {
    msgId: null,
    task: 'dialogue_draft',
    request: meta.text ?? '',
    baseVersion: meta.baseVersion ?? 0,
    out,
  });
}
