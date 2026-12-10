// Tạo game từ chat qua cầu nối (FR-WEB-10, 11, 42; SRS-01 qua web; G-W1 "tạo được game mới từ chat"; CR-13 EP-WEB-57, 58).
// Đóng vai trình duyệt + cầu nối: nhận `pending`, gửi kết quả; máy chủ không gọi Claude, kiểm outputSchema, ghi sử dụng.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ChatReply, IntakeStepView } from '@gamestudio/web-shared';

import { usageRecords } from './db/schema.js';
import { ANALYSIS, BRIEF, CLARIFY, DESC } from './intake.fixtures.js';
import { seedUser, startTestApp, type TestApp } from './test-helpers.js';

let t: TestApp;
beforeEach(async () => {
  t = await startTestApp();
});
afterEach(async () => t.close());

const usage = {
  model: 'claude-sonnet-5-5',
  inTokens: 1000,
  outTokens: 200,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costUsd: 0.01,
  latencyMs: 5000,
};

describe('tiếp nhận qua cầu nối', () => {
  it('mô tả → analyze → clarify → câu hỏi → mặc định → brief → xác nhận → game v1 trong thư viện', async () => {
    const u = await seedUser(t, 'c@x.vn', 'creator');
    const post = async (url: string, body: unknown) =>
      (await t.req('POST', url, u.cookie, body)).json() as IntakeStepView;

    let v = await post('/api/intake', { text: DESC });
    expect(v).toMatchObject({ status: 'ChoCauNoi', pending: { n: 1, task: 'analyze', schema: 'intake-handoff/1' } });
    const sid = v.sessionId;
    v = await post(`/api/intake/${sid}/relay`, { n: 1, data: ANALYSIS, usage });
    expect(v.pending).toMatchObject({ n: 2, task: 'clarify' });
    v = await post(`/api/intake/${sid}/relay`, { n: 2, data: CLARIFY, usage });
    expect(v.status).toBe('ChoTraLoi');
    expect(v.questions?.map((q) => q.id)).toEqual(['q-scale-1']);
    v = await post(`/api/intake/${sid}/answers`, { useDefaults: true });
    expect(v.pending).toMatchObject({ n: 3, task: 'brief' });
    v = await post(`/api/intake/${sid}/relay`, { n: 3, data: BRIEF, usage });
    expect(v.status).toBe('ChoXacNhan');
    expect(v.briefMd).toContain('# Làng chài hoàng hôn');

    const c = await t.req('POST', `/api/intake/${sid}/confirm`, u.cookie, {});
    expect(c.status).toBe(201);
    expect(c.json()).toMatchObject({ gameId: 'lang-chai-hoang-hon', version: 1, fastJobId: expect.any(String) });
    const lib = (await t.req('GET', '/api/games', u.cookie)).json() as { items: { id: string; myPerm: string }[] };
    expect(lib.items).toMatchObject([{ id: 'lang-chai-hoang-hon', myPerm: 'chu' }]);
    const data = (await t.req('GET', '/api/games/lang-chai-hoang-hon/data', u.cookie)).json() as {
      version: number;
      data: Record<string, unknown>;
    };
    expect(data.version).toBe(1);
    expect(Object.keys(data.data)).toEqual(expect.arrayContaining(['game.json', 'world.json']));

    // Lịch sử chat của phiên chuyển sang game; tìm được trong lịch sử.
    const chat = (await t.req('GET', '/api/games/lang-chai-hoang-hon/chat', u.cookie)).json() as {
      items: { kind: string }[];
    };
    expect(chat.items.map((m) => m.kind)).toEqual(expect.arrayContaining(['user', 'ai', 'system']));
    const found = (
      await t.req('GET', `/api/games/lang-chai-hoang-hon/chat?q=${encodeURIComponent('hải âu')}`, u.cookie)
    ).json() as { items: unknown[] };
    expect(found.items).toHaveLength(1);

    // Ghi sử dụng: 3 lời gọi, service claude-code, chi phí của người dùng (self_paid).
    const rows = await t.d.db.select().from(usageRecords);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.service === 'claude-code' && r.selfPaid)).toBe(true);
    expect(rows.map((r) => r.task).sort()).toEqual(['analyze', 'brief', 'clarify']);
  });

  it('kết quả sai outputSchema → ERR-BRG-03 kèm pending, gửi lại đúng thì đi tiếp; sai n → ERR-BRG-04', async () => {
    const u = await seedUser(t, 'c@x.vn', 'creator');
    const v = (await t.req('POST', '/api/intake', u.cookie, { text: DESC })).json() as IntakeStepView;
    const bad = await t.req('POST', `/api/intake/${v.sessionId}/relay`, u.cookie, { n: 1, data: { sai: true } });
    expect(bad.status).toBe(422);
    expect(bad.json()).toMatchObject({ error: { code: 'ERR-BRG-03', params: { pending: { n: 1 } } } });
    expect(
      (await t.req('POST', `/api/intake/${v.sessionId}/relay`, u.cookie, { n: 7, data: {} })).json(),
    ).toMatchObject({ error: { code: 'ERR-BRG-04' } });
    const ok = (
      await t.req('POST', `/api/intake/${v.sessionId}/relay`, u.cookie, { n: 1, data: ANALYSIS })
    ).json() as IntakeStepView;
    expect(ok.pending?.n).toBe(2);
  });

  it('phiên của người khác → 404; Người xem hệ thống không tạo game → 403', async () => {
    const u = await seedUser(t, 'c@x.vn', 'creator');
    const o = await seedUser(t, 'd@x.vn', 'creator');
    const v = (await t.req('POST', '/api/intake', u.cookie, { text: DESC })).json() as IntakeStepView;
    expect((await t.req('GET', `/api/intake/${v.sessionId}`, o.cookie)).status).toBe(404);
    const viewer = await seedUser(t, 'x@x.vn', 'viewer');
    expect((await t.req('POST', '/api/intake', viewer.cookie, { text: DESC })).status).toBe(403);
  });

  it('chat hỏi đáp về game qua cầu nối (FR-WEB-13: không tạo đề xuất); yêu cầu sửa không có thao tác → chỉ trả lời', async () => {
    const u = await seedUser(t, 'c@x.vn', 'creator');
    const { createGame } = await import('./services/games.js');
    await t.d.db.transaction(async (tx) => {
      await createGame(tx as never, t.d, u.id, {
        id: 'g1',
        name: 'G1',
        data: { 'game.json': { title: 'G1', npcs: 3 } },
        source: 'import',
        summary: '',
      });
    });
    const r = (await t.req('POST', '/api/games/g1/chat', u.cookie, { text: 'Game có mấy NPC?' })).json() as ChatReply;
    expect(r.pending).toMatchObject({ task: 'propose', n: 1 });
    expect(JSON.stringify(r.pending?.messages)).toContain('npcs');
    const a = (
      await t.req('POST', `/api/games/g1/chat/${r.relayId}/relay`, u.cookie, {
        n: 1,
        data: { kind: 'question', text: 'Có 3 NPC.' },
        usage,
      })
    ).json() as ChatReply;
    expect(a.reply).toMatchObject({ kind: 'ai', body: 'Có 3 NPC.' });
    expect(
      (
        await t.req('POST', `/api/games/g1/chat/${r.relayId}/relay`, u.cookie, {
          n: 1,
          data: { kind: 'question', text: 'x' },
        })
      ).json(),
    ).toMatchObject({
      error: { code: 'ERR-BRG-04' },
    });
    const r2 = (await t.req('POST', '/api/games/g1/chat', u.cookie, { text: 'Thêm một con chó' })).json() as ChatReply;
    const a2 = (
      await t.req('POST', `/api/games/g1/chat/${r2.relayId}/relay`, u.cookie, {
        n: 1,
        data: { kind: 'change', text: 'Thêm chó.' },
      })
    ).json() as ChatReply;
    expect(a2.reply?.body).toBe('Thêm chó.');
    expect(a2.proposal).toBeUndefined();
    const page = (await t.req('GET', '/api/games/g1/chat?limit=2', u.cookie)).json() as {
      items: unknown[];
      next?: string;
    };
    expect(page.items).toHaveLength(2);
    expect(page.next).toBeDefined();
  });
});
