// T-0077: tiến độ (FR-WEB-61, FR-INT-34), Build phần thay đổi dryRun (FR-WEB-63), "Đang dở" (FR-WEB-60), cờ nâng cấp
// (FR-WEB-68). Dùng step.json thật của engine/build/steps và mẫu games/_template.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { planStaleFs } from '@gamestudio/cli/lib';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { briefVersions, jobs } from './db/schema.js';
import { createGame } from './services/games.js';
import { readHead } from './services/versions.js';
import { seedUser, startTestApp, type TestApp } from './test-helpers.js';

let t: TestApp;
let chu: { id: string; cookie: string };
const TPL = join(import.meta.dirname, '../../../games/_template/data');
const data = Object.fromEntries(
  ['game.json', 'world.json', 'budgets.json', 'palette.json'].map((f) => [
    f,
    JSON.parse(readFileSync(join(TPL, f), 'utf8')) as unknown,
  ]),
);

beforeAll(async () => {
  t = await startTestApp();
  chu = await seedUser(t, 'chu@x.vn', 'creator');
  await t.d.db.transaction(async (tx) => {
    await createGame(tx as never, t.d, chu.id, { id: 'g1', name: 'G1', data, source: 'import', summary: '' });
    await createGame(tx as never, t.d, chu.id, { id: 'g2', name: 'G2', data, source: 'import', summary: '' });
    await tx.insert(briefVersions).values({ gameId: 'g1', n: 1, brief: {}, briefMd: '#', status: 'DaXacNhan' });
  });
});
afterAll(async () => t.close());

describe('tiến độ', () => {
  it('chưa có brief → ChoXacNhanBrief, có tóm tắt tiếng Việt', async () => {
    const r = await t.req('GET', '/api/games/g2/status', chu.cookie);
    expect(r.status).toBe(200);
    const s = r.json() as { report: { stage: string; schema: string }; summary: string[] };
    expect(s.report).toMatchObject({ schema: 'status/1', stage: 'ChoXacNhanBrief' });
    expect(s.summary.length).toBeGreaterThan(0);
  });

  it('brief đã xác nhận, chưa build → ChuaBuild, next build; lần hai lấy từ đệm', async () => {
    const s = (await t.req('GET', '/api/games/g1/status', chu.cookie)).json() as {
      report: { stage: string; next: { action: string } };
      cached: boolean;
    };
    expect(s.report.stage).toBe('ChuaBuild');
    expect(s.report.next.action).toBe('build');
    expect(s.cached).toBe(false);
    const again = (await t.req('GET', '/api/games/g1/status', chu.cookie)).json() as { cached: boolean };
    expect(again.cached).toBe(true);
  });

  it('dryRun liệt kê bước chưa build, không tạo job', async () => {
    const r = await t.req('POST', '/api/games/g1/jobs', chu.cookie, { type: 'build', dryRun: true });
    expect(r.status).toBe(200);
    const d = r.json() as { steps: { step: string; reason: string }[]; estimateMinutes: number };
    expect(d.steps.length).toBeGreaterThan(0);
    expect(d.steps.every((s) => s.reason === 'never' || s.reason === 'upstream_stale')).toBe(true);
    expect(d.estimateMinutes).toBeGreaterThan(0);
    expect(((await t.req('GET', '/api/games/g1/jobs', chu.cookie)).json() as unknown[]).length).toBe(0);
  });

  it('thư viện: thẻ có stage, lọc Đang dở', async () => {
    const lib = (await t.req('GET', '/api/games?filter=unfinished', chu.cookie)).json() as {
      items: { id: string; stage: string | null }[];
    };
    expect(lib.items.map((g) => g.id).sort()).toEqual(['g1', 'g2']);
    expect(lib.items.find((g) => g.id === 'g1')?.stage).toBe('ChuaBuild');
  });

  it('cache index của worker làm bước hết cũ', async () => {
    // Không dựng lại toàn bộ build: chỉ kiểm đệm bị xoá khi chỉ mục cache đổi (khoá đổi).
    const dir = t.d.objects.path('private/cache/g1/build/cache');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.json'), JSON.stringify({ schema: 'cache-index/1', entries: [] }));
    const s = (await t.req('GET', '/api/games/g1/status', chu.cookie)).json() as { cached: boolean };
    expect(s.cached).toBe(false);
  });

  it('ngay sau build tier vừa (data/ dạng worker): không còn bước cũ', async () => {
    const d3 = { ...data, 'dialogue/a.json': { schema: 'x', nodes: [] } };
    await t.d.db.transaction(async (tx) => {
      await createGame(tx as never, t.d, chu.id, { id: 'g3', name: 'G3', data: d3, source: 'import', summary: '' });
      await tx.insert(briefVersions).values({ gameId: 'g3', n: 1, brief: {}, briefMd: '#', status: 'DaXacNhan' });
    });
    // Giả lập worker build xong: thư mục như runner.ts (JSON thụt 2 + '\n'), dựng chỉ mục từng tầng với tier 'vua'.
    const g = mkdtempSync(join(tmpdir(), 'gs-w-'));
    // Như worker: dữ liệu lấy từ bản đầu (jsonb đổi thứ tự khoá), không từ đối tượng gốc.
    for (const [k, v] of Object.entries((await readHead(t.d.db, 'g3')).data)) {
      mkdirSync(dirname(join(g, 'data', k)), { recursive: true });
      writeFileSync(join(g, 'data', k), JSON.stringify(v, null, 2) + '\n');
    }
    const entries: object[] = [];
    const idx = join(g, 'build', 'cache', 'index.json');
    mkdirSync(dirname(idx), { recursive: true });
    for (let i = 0; i < 50; i++) {
      writeFileSync(idx, JSON.stringify(entries));
      const p = planStaleFs({ gameDir: g, stepsDir: t.d.config.stepsDir ?? '', tier: 'vua' });
      if (!p.ok) throw new Error(p.error.message);
      const ready = p.value.items.filter((x) => x.inputHash !== '');
      if (p.value.items.length === 0) break;
      for (const x of ready)
        entries.push({
          step: x.step,
          ...(x.zone ? { zone: x.zone } : {}),
          tier: 'vua',
          inputHash: x.inputHash,
          outputHash: `sha256:${createHash('sha256').update(x.key).digest('hex')}`,
          at: '2026-12-13T00:00:00Z',
          durationS: 1,
          ok: true,
        });
    }
    await t.d.objects.put('private/cache/g3/build/cache/index.json', readFileSync(idx));
    rmSync(g, { recursive: true, force: true });
    const now = new Date(t.clock.t);
    await t.d.db.insert(jobs).values({
      id: 'b3',
      gameId: 'g3',
      type: 'build',
      params: { zone: 'z1', tier: 'vua' },
      status: 'Xong',
      result: 'ok',
      requestedBy: chu.id,
      dataVersion: 1,
      dataHash: 'h',
      snapshotRef: 's',
      startedAt: now,
      finishedAt: now,
    });
    const s = (await t.req('GET', '/api/games/g3/status', chu.cookie)).json() as {
      report: { zones: { staleSteps: string[] }[]; stage: string };
    };
    expect(entries.length).toBeGreaterThan(3);
    expect(s.report.zones.flatMap((z) => z.staleSteps)).toEqual([]);
    expect(s.report.stage).not.toBe('CanBuild');
  });
});
