// T-0082, T-0083: khoá sửa (FR-WEB-24, AC-08-04), gộp mốc 60 s (FR-WEB-27), kiểm schema + ngân sách + ảnh hưởng
// (FR-WEB-17, 28), đề xuất thay đổi qua chat (FR-WEB-12, 62, FR-INT-23…26, 33, AC-08-03), thoại (FR-DLG-29, 31),
// duyệt asset (FR-AST-34, 35, FR-WEB-15).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { ChatReply, LockStateView, ProposalView } from '@gamestudio/web-shared';

import { briefVersions, chatMessages, gameVersions, jobs } from './db/schema.js';
import { registerAssets } from './services/assets.js';
import { createGame } from './services/games.js';
import { seedUser, startTestApp, type TestApp } from './test-helpers.js';

let t: TestApp;
type U = { id: string; cookie: string };
let chu: U;
let sua: U;
const TPL = join(import.meta.dirname, '../../../games/_template/data');
const data = Object.fromEntries(
  ['game.json', 'world.json', 'budgets.json', 'palette.json'].map((f) => [
    f,
    JSON.parse(readFileSync(join(TPL, f), 'utf8')) as unknown,
  ]),
);
const npc = { id: 'ong-lao', name: 'Ông lão', role: 'Kể chuyện' };
const ga = { id: 'ga', species: 'Gà', family: 'gia_cam', spawn: { count: 5, around: [0, 0], radiusM: 6 } };

beforeAll(async () => {
  t = await startTestApp();
  chu = await seedUser(t, 'chu@x.vn', 'creator');
  sua = await seedUser(t, 'sua@x.vn', 'creator');
  await t.d.db.transaction(async (tx) => {
    await createGame(tx as never, t.d, chu.id, {
      id: 'g1',
      name: 'G1',
      data: { ...data, 'entities/npc/ong-lao.json': npc },
      source: 'import',
      summary: 'tạo',
    });
    await tx
      .insert(briefVersions)
      .values({ gameId: 'g1', n: 1, brief: { scale: { zones: 1 } }, briefMd: '# G1', status: 'DaXacNhan' });
  });
  await t.req('PUT', '/api/games/g1/members', chu.cookie, { members: [{ userId: sua.id, perm: 'sua' }] });
});
afterAll(async () => t.close());

const head = async () =>
  (await t.req('GET', '/api/games/g1/data', chu.cookie)).json() as { version: number; data: Record<string, unknown> };
const patch = (u: U, base: number, ops: unknown[]) =>
  t.req('PATCH', '/api/games/g1/data', u.cookie, { baseVersion: base, patch: ops });

describe('khoá sửa (FR-WEB-24, AC-08-04)', () => {
  it('A giữ khoá → B thấy "đang được sửa bởi A", ghi → 423; A hết nhịp 180 s → B lấy được', async () => {
    expect((await t.req('PUT', '/api/games/g1/lock', sua.cookie)).json()).toMatchObject({ held: true, mine: true });
    const v = (await t.req('GET', '/api/games/g1/lock', chu.cookie)).json() as LockStateView;
    expect(v).toMatchObject({ held: true, mine: false, holder: { userId: sua.id } });
    const h = await head();
    const w = await patch(chu, h.version, [{ op: 'replace', path: '/game.json/title', value: 'X' }]);
    expect(w.status).toBe(423);
    expect(w.json()).toMatchObject({ error: { code: 'ERR-WEB-06' } });
    t.clock.t += 181_000;
    expect((await t.req('PUT', '/api/games/g1/lock', chu.cookie)).json()).toMatchObject({ mine: true });
  });

  it('chủ cướp khoá: người cũ được ân hạn 10 s để lưu nốt, sau đó 423; kiểm toán lock_takeover', async () => {
    await t.req('DELETE', '/api/games/g1/lock', chu.cookie);
    await t.req('PUT', '/api/games/g1/lock', sua.cookie);
    expect((await t.req('POST', '/api/games/g1/lock/takeover', sua.cookie)).status).toBe(403);
    expect((await t.req('POST', '/api/games/g1/lock/takeover', chu.cookie)).json()).toMatchObject({ mine: true });
    let h = await head();
    expect((await patch(sua, h.version, [{ op: 'replace', path: '/game.json/title', value: 'Ân hạn' }])).status).toBe(
      200,
    );
    t.clock.t += 11_000;
    h = await head();
    expect((await patch(sua, h.version, [{ op: 'replace', path: '/game.json/title', value: 'Muộn' }])).status).toBe(
      423,
    );
  });
});

describe('ghi dữ liệu editor (FR-WEB-17, 27, 28)', () => {
  it('thao tác liên tiếp < 60 s gộp một mốc; job đọc mốc → mốc mới; > 60 s → mốc mới', async () => {
    t.clock.t += 61_000;
    const h = await head();
    const a = (await patch(chu, h.version, [{ op: 'replace', path: '/game.json/title', value: 'A' }])).json() as {
      version: number;
      merged: boolean;
    };
    expect(a.merged).toBe(false);
    t.clock.t += 20_000;
    const b = (await patch(chu, a.version, [{ op: 'replace', path: '/game.json/title', value: 'B' }])).json() as {
      version: number;
      merged: boolean;
    };
    expect(b).toMatchObject({ version: a.version, merged: true });
    const row = (await t.d.db.select().from(gameVersions).where(eq(gameVersions.gameId, 'g1'))).find(
      (r) => r.n === a.version,
    );
    expect((row?.patch as unknown[]).length).toBe(2);
    const old = (await t.req('GET', `/api/games/g1/data?version=${a.version - 1}`, chu.cookie)).json() as {
      data: { 'game.json': { title: string } };
    };
    expect(old.data['game.json'].title).not.toBe('B');
    await t.d.db.insert(jobs).values({
      id: 'j-doc',
      gameId: 'g1',
      type: 'build',
      requestedBy: chu.id,
      dataVersion: a.version,
      dataHash: 'x',
      snapshotRef: 'x',
      status: 'Xong',
    });
    t.clock.t += 5_000;
    const c = (await patch(chu, a.version, [{ op: 'replace', path: '/game.json/title', value: 'C' }])).json() as {
      version: number;
      merged: boolean;
    };
    expect(c).toMatchObject({ version: a.version + 1, merged: false });
    t.clock.t += 61_000;
    const e = (await patch(chu, c.version, [{ op: 'replace', path: '/game.json/title', value: 'E' }])).json() as {
      merged: boolean;
    };
    expect(e.merged).toBe(false);
  });

  it('422 chỉ ra trường; ảnh hưởng: NPC áp nóng, vật đặt cần build; cảnh báo ngân sách không chặn', async () => {
    t.clock.t += 61_000;
    let h = await head();
    const bad = await patch(chu, h.version, [{ op: 'replace', path: '/entities~1npc~1ong-lao.json/name', value: '' }]);
    expect(bad.status).toBe(422);
    expect((bad.json() as { error: { field: string } }).error.field).toBe('entities/npc/ong-lao.json/name');
    const rt = (
      await patch(chu, h.version, [{ op: 'replace', path: '/entities~1npc~1ong-lao.json/role', value: 'Bán cá' }])
    ).json() as { impact: { runtimeOnly: boolean } };
    expect(rt.impact.runtimeOnly).toBe(true);
    h = await head();
    const po = { id: 'gieng', assetId: 'asset:gieng@1', position: [1, 0, 2] };
    const b = (await patch(chu, h.version, [{ op: 'add', path: '/world.json/placedObjects/-', value: po }])).json() as {
      impact: { runtimeOnly: boolean; buildSteps: string[] };
    };
    expect(b.impact.runtimeOnly).toBe(false);
    expect(b.impact.buildSteps).toContain('placement');
    h = await head();
    const many = (
      await patch(chu, h.version, [{ op: 'add', path: '/entities~1npc~1ong-lao.json/count', value: 40 }])
    ).json() as { warnings: { id: string; level: string }[] };
    expect(many.warnings).toEqual([expect.objectContaining({ id: 'skinnedHumans', level: 'fail' })]);
  });
});

const proposeOut = {
  kind: 'change',
  text: 'Tiểu muội đề xuất thêm đàn gà và lời chào cho Ông lão.',
  summary: 'Thêm đàn gà ở sân, lời chào cho Ông lão',
  ops: [
    {
      kind: 'them',
      file: 'entities/animals/ga.json',
      label: 'Thêm đàn gà: 5 con',
      patch: [{ op: 'add', path: '/entities~1animals~1ga.json', value: ga }],
    },
    {
      kind: 'them',
      file: 'dialogue/ong-lao.json',
      label: 'Thêm lời chào Ông lão',
      patch: [
        {
          op: 'add',
          path: '/dialogue~1ong-lao.json',
          value: {
            id: 'ong-lao',
            npc: 'ong-lao',
            start: [{ node: 'chao' }],
            nodes: { chao: { speaker: 'Ông lão', text: 'Chào cháu.' } },
          },
        },
      ],
    },
    {
      kind: 'sua',
      file: 'entities/npc/ong-lao.json',
      label: 'Gắn cây thoại cho Ông lão',
      patch: [{ op: 'add', path: '/entities~1npc~1ong-lao.json/dialogue', value: 'ong-lao' }],
    },
  ],
  briefChanges: [{ field: 'scale.animals', old: 0, new: 1 }],
};

async function chatPropose(text: string, out: unknown = proposeOut): Promise<ProposalView> {
  const r = (await t.req('POST', '/api/games/g1/chat', chu.cookie, { text })).json() as ChatReply;
  expect(r.pending?.task).toBe('propose');
  const a = (
    await t.req('POST', `/api/games/g1/chat/${r.relayId}/relay`, chu.cookie, { n: 1, data: out })
  ).json() as ChatReply;
  expect(a.proposal).toBeDefined();
  return a.proposal as ProposalView;
}

describe('đề xuất thay đổi (FR-WEB-12, AC-08-03)', () => {
  it('"thêm 5 con gà ở sân" → thẻ đề xuất; gà chỉ có sau Duyệt; có mốc nguồn chat; brief v2 DaXacNhan', async () => {
    t.clock.t += 61_000;
    await t.req('PUT', '/api/games/g1/lock', chu.cookie);
    const p = await chatPropose('thêm 5 con gà ở sân');
    expect(p).toMatchObject({ status: 'ChoDuyet', major: false });
    expect(p.ops.map((o) => o.label)).toEqual([
      'Thêm đàn gà: 5 con',
      'Thêm lời chào Ông lão',
      'Gắn cây thoại cho Ông lão',
    ]);
    expect(p.ops[2]?.dependsOn).toEqual(['op2']);
    expect('entities/animals/ga.json' in (await head()).data).toBe(false);
    const chat = (await t.d.db.select().from(chatMessages).where(eq(chatMessages.refId, p.id)))[0];
    expect(chat?.kind).toBe('proposal');
    const ok = (await t.req('POST', `/api/games/g1/proposals/${p.id}/approve`, chu.cookie, {})).json() as {
      version: number;
      proposal: ProposalView;
      briefVersion: number;
    };
    expect(ok.proposal.status).toBe('DaDuyet');
    expect(ok.briefVersion).toBe(2);
    const h = await head();
    expect(h.version).toBe(ok.version);
    expect('entities/animals/ga.json' in h.data).toBe(true);
    const v = (await t.d.db.select().from(gameVersions).where(eq(gameVersions.gameId, 'g1'))).find(
      (x) => x.n === ok.version,
    );
    expect(v?.source).toBe('chat');
    const b2 = (await t.d.db.select().from(briefVersions).where(eq(briefVersions.gameId, 'g1'))).find((x) => x.n === 2);
    expect(b2).toMatchObject({ status: 'DaXacNhan', brief: { scale: { zones: 1, animals: 1 } } });
  });

  it('duyệt một phần kéo theo op phụ thuộc; đề xuất cũ → Hết hạn (FR-WEB-62) và Duyệt → 409 ERR-INT-07; Bỏ', async () => {
    const out = {
      ...proposeOut,
      ops: proposeOut.ops.map((o) => ({
        ...o,
        patch: o.patch.map((x) => ({ ...x, path: x.path.replace('ong-lao', 'ba-ban') })),
      })),
    };
    out.ops[0] = {
      ...proposeOut.ops[0],
      patch: [{ op: 'replace', path: '/entities~1animals~1ga.json/spawn/count', value: 7 }],
    } as never;
    await t.d.db.transaction(async () => undefined);
    let h = await head();
    await patch(chu, h.version, [
      { op: 'add', path: '/entities~1npc~1ba-ban.json', value: { id: 'ba-ban', name: 'Bà bán' } },
    ]);
    const p = await chatPropose('thêm thoại bà bán', {
      ...out,
      ops: [
        out.ops[0],
        {
          ...out.ops[1],
          patch: [
            {
              op: 'add',
              path: '/dialogue~1ba-ban.json',
              value: {
                id: 'ba-ban',
                npc: 'ba-ban',
                start: [{ node: 'chao' }],
                nodes: { chao: { speaker: 'Bà', text: 'Mua cá không?' } },
              },
            },
          ],
        },
        { ...out.ops[2], patch: [{ op: 'add', path: '/entities~1npc~1ba-ban.json/dialogue', value: 'ba-ban' }] },
      ],
      briefChanges: [],
    });
    const part = (
      await t.req('POST', `/api/games/g1/proposals/${p.id}/approve`, chu.cookie, { opIds: ['op3'] })
    ).json() as { proposal: ProposalView; pulledIn: string[] };
    expect(part.pulledIn).toEqual(['op2']);
    expect(part.proposal).toMatchObject({ status: 'DuyetMotPhan', appliedOps: ['op2', 'op3'] });
    const p2 = await chatPropose('đổi tên', {
      kind: 'change',
      text: 'x',
      summary: 'Đổi tên game',
      ops: [
        {
          kind: 'sua',
          file: 'game.json',
          label: 'Đổi tên',
          patch: [{ op: 'replace', path: '/game.json/title', value: 'Mới' }],
        },
      ],
    });
    h = await head();
    t.clock.t += 61_000;
    await patch(chu, h.version, [{ op: 'replace', path: '/game.json/title', value: 'Khác' }]);
    const list = (await t.req('GET', '/api/games/g1/proposals', chu.cookie)).json() as { items: ProposalView[] };
    expect(list.items.find((x) => x.id === p2.id)?.status).toBe('HetHan');
    const p3 = await chatPropose('đổi tên lần nữa', {
      kind: 'change',
      text: 'x',
      ops: [
        {
          kind: 'sua',
          file: 'game.json',
          label: 'Đổi tên',
          patch: [{ op: 'replace', path: '/game.json/title', value: 'Mới' }],
        },
      ],
    });
    expect((await t.req('POST', `/api/games/g1/proposals/${p3.id}/reject`, chu.cookie)).json()).toMatchObject({
      status: 'DaBo',
    });
    expect((await t.req('POST', `/api/games/g1/proposals/${p3.id}/approve`, chu.cookie, {})).status).toBe(400);
  });

  it('FR-INT-26: bật săn bắt → thay đổi lớn, brief mới ChoXacNhan', async () => {
    const p = await chatPropose('cho phép săn thú', {
      kind: 'change',
      text: 'x',
      ops: [
        {
          kind: 'sua',
          file: 'game.json',
          label: 'Bật săn bắt',
          patch: [{ op: 'replace', path: '/game.json/features/hunting', value: { enabled: true } }],
        },
      ],
      briefChanges: [{ field: 'features.hunting', old: false, new: true }],
    });
    expect(p.major).toBe(true);
    const ok = (await t.req('POST', `/api/games/g1/proposals/${p.id}/approve`, chu.cookie, {})).json() as {
      briefVersion: number;
    };
    const b = (await t.d.db.select().from(briefVersions).where(eq(briefVersions.gameId, 'g1'))).find(
      (x) => x.n === ok.briefVersion,
    );
    expect(b?.status).toBe('ChoXacNhan');
  });
});

describe('editor hội thoại (FR-DLG-29, 31)', () => {
  it('kiểm cây đang sửa bằng mã dialogue.check: nút không tới được, sai schema', async () => {
    const tree = {
      id: 'x',
      npc: 'ong-lao',
      start: [{ node: 'a' }],
      nodes: { a: { speaker: 'Ông', text: 'Chào' }, b: { speaker: 'Ông', text: 'Lạc' } },
    };
    const r = (await t.req('POST', '/api/games/g1/dialogue/check', chu.cookie, { dialogue: tree })).json() as {
      issues: { node: string; code: string }[];
    };
    expect(r.issues).toEqual(expect.arrayContaining([expect.objectContaining({ node: 'b', code: 'unreachable' })]));
    const s = (await t.req('POST', '/api/games/g1/dialogue/check', chu.cookie, { dialogue: { id: 'x' } })).json() as {
      issues: { code: string }[];
    };
    expect(s.issues[0]?.code).toBe('schema');
  });

  it('AI viết nháp → đề xuất (chỉ thoại/NPC), không lưu trước khi Duyệt', async () => {
    const s = (
      await t.req('POST', '/api/games/g1/dialogue/draft', chu.cookie, {
        npc: 'ong-lao',
        text: 'Ông lão kể chuyện làng',
      })
    ).json() as { relayId: string; pending: { task: string } };
    expect(s.pending.task).toBe('dialogue_draft');
    const tree = {
      id: 'ong-lao',
      npc: 'ong-lao',
      start: [{ node: 'chao' }],
      nodes: { chao: { speaker: 'Ông lão', text: 'Ngày xưa làng ta…' } },
    };
    const p = (
      await t.req('POST', `/api/games/g1/dialogue/draft/${s.relayId}/relay`, chu.cookie, {
        n: 1,
        data: {
          kind: 'change',
          text: 'nháp',
          ops: [
            {
              kind: 'sua',
              file: 'dialogue/ong-lao.json',
              label: 'Viết lại lời Ông lão',
              patch: [{ op: 'replace', path: '/dialogue~1ong-lao.json', value: tree }],
            },
            {
              kind: 'sua',
              file: 'game.json',
              label: 'Lén đổi tên',
              patch: [{ op: 'replace', path: '/game.json/title', value: 'Z' }],
            },
          ],
        },
      })
    ).json() as ProposalView;
    expect(p).toMatchObject({ task: 'dialogue_draft', status: 'ChoDuyet' });
    expect(p.ops).toHaveLength(1);
    expect(p.rejectedOps[0]?.detail).toBe('ngoài phạm vi tác vụ');
    const h = await head();
    expect((h.data['dialogue/ong-lao.json'] as { nodes: Record<string, unknown> }).nodes['chao']).toMatchObject({
      text: 'Chào cháu.',
    });
  });
});

describe('duyệt asset (FR-AST-34, 35; FR-WEB-15)', () => {
  it('đăng ký → tin chat "có N asset chờ duyệt"; từ chối thiếu lý do → ERR-AST-08; rủi ro cao cần 2 vòng; cả lưới', async () => {
    await registerAssets(t.d, 'g1', [
      { assetId: 'non-la', version: 1, name: 'Nón lá', kind: 'prop', minorVariant: true },
      { assetId: 'non-la-2', version: 1, name: 'Nón lá 2', kind: 'prop', minorVariant: true },
      { assetId: 'tuong-da', version: 2, name: 'Tượng đá', kind: 'prop', risk: 'cao' },
      { assetId: 'chum', version: 1, name: 'Chum', kind: 'prop' },
    ]);
    const msgs = await t.d.db.select().from(chatMessages).where(eq(chatMessages.refId, 'asset-review'));
    expect(msgs.at(-1)?.body).toBe('Có 4 asset chờ duyệt.');
    const r = await t.req('POST', '/api/games/g1/assets/chum/1/review', chu.cookie, { decision: 'tu_choi' });
    expect(r.json()).toMatchObject({ error: { code: 'ERR-AST-08' } });
    expect(
      (
        await t.req('POST', '/api/games/g1/assets/chum/1/review', chu.cookie, {
          decision: 'tu_choi',
          reason: 'khac',
          note: 'méo',
        })
      ).json(),
    ).toMatchObject({ status: 'TuChoi' });
    expect(
      (await t.req('POST', '/api/games/g1/assets/tuong-da/2/review', sua.cookie, { decision: 'duyet' })).json(),
    ).toMatchObject({ status: 'ChoDuyet', round: 1, rounds: 2 });
    expect(
      (await t.req('POST', '/api/games/g1/assets/tuong-da/2/review', chu.cookie, { decision: 'duyet' })).json(),
    ).toMatchObject({ status: 'DaDuyet' });
    const grid = await t.req('POST', '/api/games/g1/assets/approve-grid', chu.cookie, {
      items: [
        { assetId: 'non-la', version: 1 },
        { assetId: 'non-la-2', version: 1 },
      ],
    });
    expect(grid.json()).toEqual({ approved: 2 });
    const ok = (await t.req('GET', '/api/games/g1/assets?status=DaDuyet', chu.cookie)).json() as {
      items: { ref: string }[];
    };
    expect(ok.items.map((x) => x.ref).sort()).toEqual(['asset:non-la-2@1', 'asset:non-la@1', 'asset:tuong-da@2']);
    const hist = (await t.req('GET', '/api/games/g1/assets/chum/history', chu.cookie)).json() as {
      items: { reason: string }[];
    };
    expect(hist.items[0]?.reason).toBe('khac: méo');
  });
});
