// Phát lại phiên tiếp nhận (tách từ intake.ts, giới hạn ~300 dòng): RelayLlmClient đọc kết quả cầu nối theo n
// (CR-13; cùng cơ chế với `engine new-game`, MOD-INT-17). FR-WEB-11, TBL-WEB-09.
import { and, eq, isNotNull } from 'drizzle-orm';

import {
  analyze,
  answer,
  MemoryIntakeStore,
  reverseBrief,
  RelayLlmClient,
  type Answers,
  type Deps,
  type IntakeSessionState,
  type Result,
  type Step,
} from '@gamestudio/intake';
import type { IntakeStepView } from '@gamestudio/web-shared';

import type { intakeSessions } from '../db/schema.js';
import { games, relayCalls } from '../db/schema.js';
import type { AppDeps } from '../deps.js';

export interface IntakeImageIn {
  name: string;
  mime: string;
  base64: string;
}
export interface StoredInput {
  description: string;
  language: 'vi' | 'en';
  images: IntakeImageIn[];
  /** W4 (FR-INT-32, FR-WEB-67; T-0092): suy brief nháp từ dữ liệu game đã nhập, qua cầu nối như tiếp nhận. */
  reverse?: { gameId: string; data: Record<string, unknown> };
}
export interface Round {
  answers: Answers;
  useDefaults: boolean;
}
export type Row = typeof intakeSessions.$inferSelect;

export const scopeOf = (sid: string): string => `intake:${sid}`;

export async function replay(d: AppDeps, row: Row): Promise<{ r: Result<Step>; deps: Deps }> {
  const answered = await d.db
    .select({ n: relayCalls.n, response: relayCalls.response })
    .from(relayCalls)
    .where(and(eq(relayCalls.scope, scopeOf(row.id)), isNotNull(relayCalls.response)));
  const deps: Deps = {
    llm: new RelayLlmClient(new Map(answered.map((a) => [a.n, a.response]))),
    store: new MemoryIntakeStore(),
    clock: { now: d.now },
    newId: () => row.id,
    template: d.config.template,
    existingGameIds: (await d.db.select({ id: games.id }).from(games)).map((g) => g.id),
  };
  const input = row.input as StoredInput;
  let r: Result<Step> = input.reverse
    ? await reverseBrief(input.reverse.data, { gameId: input.reverse.gameId, language: input.language }, deps)
    : await analyze(
        {
          description: input.description,
          language: input.language,
          images: input.images.map((i) => ({
            name: i.name,
            mime: i.mime,
            bytes: new Uint8Array(Buffer.from(i.base64, 'base64')),
          })),
        },
        deps,
      );
  for (const round of row.rounds as Round[]) {
    if (!r.ok || r.value.session.status !== 'ChoTraLoi') break;
    r = await answer(row.id, round.answers, deps, { useDefaults: round.useDefaults });
  }
  return { r, deps };
}

export function viewOf(sid: string, s: IntakeSessionState, questions: Step['questions']): IntakeStepView {
  if (s.status === 'ChoTraLoi')
    return {
      sessionId: sid,
      status: 'ChoTraLoi',
      questions: questions.map((q) => ({
        id: q.id,
        text: q.text,
        required: q.mandatory,
        choices: q.choices.map((c) => ({ id: c.id, label: c.label })),
      })),
    };
  const md = s.bundle?.files['brief/v1/game-brief.md'];
  return {
    sessionId: sid,
    status: s.status === 'ChoXacNhan' ? 'ChoXacNhan' : 'Loi',
    ...(typeof md === 'string' ? { briefMd: md } : {}),
  };
}
