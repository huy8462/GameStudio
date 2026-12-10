// Đề xuất thay đổi (MOD-WEB-11 proposals; FR-WEB-12, 62, FR-INT-23…26, 33, FR-DLG-31; AC-08-03; DDD-01 PSC-INT-07, 08;
// STM-INT-03). T-0083. Mô hình chạy trên máy người dùng qua cầu nối (CR-13); máy chủ kiểm outputSchema, kiểm từng op,
// lưu ChoDuyet; chỉ khi người dùng Duyệt mới ghi mốc phiên bản (nguồn 'chat').
import { and, desc, eq } from 'drizzle-orm';

import {
  applyProposal,
  buildProposal,
  type ChangeProposal,
  type ProposalOp,
  type ProposeOutput,
} from '@gamestudio/intake';
import { AppError, type ProposalView } from '@gamestudio/web-shared';

import type { Db } from '../db/client.js';
import { briefVersions, changeProposals, chatMessages } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { GameRow, SessionUser } from '../http/types.js';
import { audit } from './audit.js';
import { impactOf, writeData } from './data-write.js';
import { emit } from './events.js';
import { assertWriter } from './locks.js';
import { readHead } from './versions.js';

type Row = typeof changeProposals.$inferSelect;

export function toProposalView(r: Row): ProposalView {
  return {
    id: r.id,
    gameId: r.gameId,
    task: r.task,
    msgId: r.msgId,
    baseVersion: r.baseVersion,
    request: r.request,
    summary: r.summary,
    ops: r.ops as ProposalView['ops'],
    rejectedOps: r.rejectedOps as ProposalView['rejectedOps'],
    impact: r.impact as ProposalView['impact'],
    major: r.major,
    ...(r.briefUpdate ? { briefUpdate: r.briefUpdate as NonNullable<ProposalView['briefUpdate']> } : {}),
    status: r.status,
    decidedBy: r.decidedBy,
    decidedAt: r.decidedAt?.toISOString() ?? null,
    appliedOps: (r.appliedOps as string[] | null) ?? null,
    appliedVersion: r.appliedVersion,
    createdAt: r.createdAt.toISOString(),
  };
}

async function latestBrief(db: Db, gameId: string) {
  return (
    await db
      .select()
      .from(briefVersions)
      .where(eq(briefVersions.gameId, gameId))
      .orderBy(desc(briefVersions.n))
      .limit(1)
  )[0];
}

/** Sau lời gọi mô hình: dựng + lưu đề xuất ChoDuyet, thêm thẻ vào chat (kind 'proposal'). */
export async function saveProposal(
  d: AppDeps,
  u: SessionUser,
  g: GameRow,
  i: {
    msgId: string | null;
    task: 'propose' | 'dialogue_draft';
    request: string;
    baseVersion: number;
    out: ProposeOutput;
  },
): Promise<ProposalView> {
  const data = (await readHead(d.db, g.id)).data;
  const brief = await latestBrief(d.db, g.id);
  const id = d.newId();
  const p = buildProposal({
    id,
    gameId: g.id,
    baseVersion: i.baseVersion,
    request: i.request,
    out: i.out,
    data,
    impactOf: (ptrs) =>
      impactOf(
        d,
        data,
        ptrs.map((path) => ({ op: 'replace', path, value: null })),
      ),
    ...(brief ? { briefVersion: brief.n } : {}),
    ...(i.task === 'dialogue_draft' ? { only: ['/dialogue~1', '/entities~1npc~1'] } : {}),
  });
  if (p.ops.length === 0) {
    const why = p.rejectedOps.map((r) => `${r.label}: ${r.detail}`).join('; ');
    throw new AppError('ERR-BRG-03', { chiTiet: `không có thao tác hợp lệ${why ? ` (${why})` : ''}` });
  }
  const row = {
    id,
    gameId: g.id,
    authorId: u.id,
    msgId: i.msgId,
    task: i.task,
    baseVersion: p.baseVersion,
    request: p.request,
    summary: p.summary,
    ops: p.ops,
    rejectedOps: p.rejectedOps,
    impact: p.impact,
    major: p.major,
    briefUpdate: p.briefUpdate ?? null,
    status: 'ChoDuyet' as const,
    createdAt: new Date(d.now()),
  };
  await d.db.insert(changeProposals).values(row);
  await d.db.insert(chatMessages).values({
    id: d.newId(),
    gameId: g.id,
    intakeId: null,
    authorId: null,
    kind: 'proposal',
    body: p.summary,
    refId: id,
    createdAt: new Date(d.now()),
  });
  await emit(d.db, `game:${g.id}`, 'proposal.created', { id });
  return toProposalView({ ...row, decidedBy: null, decidedAt: null, appliedOps: null, appliedVersion: null });
}

/** FR-WEB-62: thẻ ChoDuyet có baseVersion cũ hiện ngay Hết hạn. */
export async function listProposals(d: AppDeps, g: GameRow, status?: string): Promise<ProposalView[]> {
  const head = await readHead(d.db, g.id);
  const rows = await d.db
    .select()
    .from(changeProposals)
    .where(eq(changeProposals.gameId, g.id))
    .orderBy(desc(changeProposals.createdAt))
    .limit(50);
  for (const r of rows)
    if (r.status === 'ChoDuyet' && r.baseVersion !== head.version) {
      await d.db.update(changeProposals).set({ status: 'HetHan' }).where(eq(changeProposals.id, r.id));
      r.status = 'HetHan';
    }
  return rows.filter((r) => !status || r.status === status).map(toProposalView);
}

export async function getProposal(d: AppDeps, g: GameRow, id: string): Promise<ProposalView> {
  return toProposalView(await one(d.db, g.id, id));
}

async function one(db: Db, gameId: string, id: string): Promise<Row> {
  const r = (
    await db
      .select()
      .from(changeProposals)
      .where(and(eq(changeProposals.id, id), eq(changeProposals.gameId, gameId)))
  )[0];
  if (!r) throw new AppError('ERR-GEN-404');
  return r;
}

function setPath(o: Record<string, unknown>, field: string, v: unknown): void {
  const keys = field.split('.').filter((k) => k && k !== '__proto__' && k !== 'constructor' && k !== 'prototype');
  let cur = o;
  keys.slice(0, -1).forEach((k) => {
    if (typeof cur[k] !== 'object' || cur[k] === null) cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  });
  const last = keys.at(-1);
  if (last) cur[last] = v;
}

/** EP-WEB-12: Duyệt (tất cả hoặc một phần) → mốc phiên bản nguồn 'chat'; briefUpdate → brief vN+1 (FR-INT-33). */
export async function approveProposal(
  d: AppDeps,
  u: SessionUser,
  g: GameRow,
  id: string,
  opIds: string[] | 'all',
): Promise<{ proposal: ProposalView; version: number; pulledIn: string[]; briefVersion?: number }> {
  const out = await d.db.transaction(async (txr) => {
    const tx = txr as unknown as Db;
    const r = await one(tx, g.id, id);
    await assertWriter(tx, g.id, u, d.now());
    const head = await readHead(tx, g.id);
    const p = { ops: r.ops as ProposalOp[], status: r.status, baseVersion: r.baseVersion } as Pick<
      ChangeProposal,
      'ops' | 'status' | 'baseVersion'
    >;
    const res = applyProposal(p, opIds, head.data, head.version);
    if (!res.ok) {
      if (res.error.code === 'ERR-INT-07') {
        await tx.update(changeProposals).set({ status: 'HetHan' }).where(eq(changeProposals.id, id));
        return { expired: true as const };
      }
      if (res.error.code === 'decided')
        throw new AppError('ERR-GEN-400', { chiTiet: `đề xuất đã ${res.error.status}` });
      throw new AppError('ERR-WEB-08', { truong: res.error.field }, res.error.field);
    }
    const labels = (r.ops as ProposalOp[]).filter((o) => res.value.appliedOps.includes(o.opId)).map((o) => o.label);
    const w = await writeData(tx, d, u, g, {
      baseVersion: head.version,
      patch: res.value.patch,
      source: 'chat',
      summary: `${r.summary}${res.value.status === 'DuyetMotPhan' ? ` (${labels.length}/${(r.ops as unknown[]).length} thao tác)` : ''}`,
    });
    let briefVersion: number | undefined;
    const bu = r.briefUpdate as ProposalView['briefUpdate'] | null;
    if (bu) {
      const prev = await latestBrief(tx, g.id);
      const brief = structuredClone((prev?.brief ?? {}) as Record<string, unknown>);
      for (const c of bu.changes) setPath(brief, c.field, c.new);
      briefVersion = (prev?.n ?? 0) + 1;
      const lines = bu.changes.map((c) => `- ${c.field}: ${JSON.stringify(c.old)} → ${JSON.stringify(c.new)}`);
      if (!r.major)
        await tx
          .update(briefVersions)
          .set({ status: 'ThayThe' })
          .where(and(eq(briefVersions.gameId, g.id), eq(briefVersions.status, 'DaXacNhan')));
      await tx.insert(briefVersions).values({
        gameId: g.id,
        n: briefVersion,
        brief,
        briefMd: `${prev?.briefMd ?? ''}\n\n## Cập nhật brief v${briefVersion}\n${lines.join('\n')}\n`,
        status: r.major ? 'ChoXacNhan' : 'DaXacNhan',
        ...(r.major ? {} : { confirmedBy: u.id, confirmedAt: new Date(d.now()) }),
      });
    }
    await tx
      .update(changeProposals)
      .set({
        status: res.value.status,
        decidedBy: u.id,
        decidedAt: new Date(d.now()),
        appliedOps: res.value.appliedOps,
        appliedVersion: w.version,
      })
      .where(eq(changeProposals.id, id));
    return { expired: false as const, version: w.version, pulledIn: res.value.pulledIn, briefVersion };
  });
  if (out.expired) throw new AppError('ERR-INT-07');
  await audit(d, {
    userId: u.id,
    action: 'proposal_approve',
    objectType: 'game',
    objectId: g.id,
    after: { id, version: out.version },
  });
  return {
    proposal: await getProposal(d, g, id),
    version: out.version,
    pulledIn: out.pulledIn,
    ...(out.briefVersion !== undefined ? { briefVersion: out.briefVersion } : {}),
  };
}

export async function rejectProposal(d: AppDeps, u: SessionUser, g: GameRow, id: string): Promise<ProposalView> {
  const r = await one(d.db, g.id, id);
  if (r.status !== 'ChoDuyet' && r.status !== 'HetHan')
    throw new AppError('ERR-GEN-400', { chiTiet: `đề xuất đã ${r.status}` });
  await d.db
    .update(changeProposals)
    .set({ status: 'DaBo', decidedBy: u.id, decidedAt: new Date(d.now()) })
    .where(eq(changeProposals.id, id));
  return getProposal(d, g, id);
}
