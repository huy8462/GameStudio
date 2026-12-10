// T-0075: worker trên PGlite (cùng migration của web/api) + engine giả: nhận theo ưu tiên, tiến độ, cache lần hai,
// thử lại lỗi môi trường, lỗi dữ liệu, huỷ khi đang chạy, worker chết (lease), doctor không đạt, purge, nâng cấp.
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ObjectStore } from '@gamestudio/web-shared/node';

import { commandFor, outcomeOf } from './commands.js';
import { claim, sweepExpired, type SqlClient } from './queue.js';
import { parseProgress } from './run-engine.js';
import { Worker } from './worker.js';

const MIG = join(import.meta.dirname, '../../api/drizzle');
const FAKE = join(import.meta.dirname, 'fixtures/fake-engine.mjs');
let pg: PGlite;
let db: SqlClient;
let objects: ObjectStore;
let w: Worker;

async function addJob(
  id: string,
  type: string,
  game: Record<string, unknown>,
  o: { priority?: number; params?: object } = {},
) {
  const ref = await objects.putSnapshot({
    gameId: 'g1',
    dataVersion: 1,
    data: { 'game.json': game },
    brief: { n: 1, md: '#', brief: {}, confirmed: true },
  });
  await db.query(
    `INSERT INTO jobs (id, game_id, type, params, requested_by, priority, data_version, data_hash, snapshot_ref)
     VALUES ($1, 'g1', $2, $3::jsonb, 'u1', $4, 1, 'h', $5)`,
    [id, type, JSON.stringify(o.params ?? { zone: 'z1' }), o.priority ?? 50, ref],
  );
}
const job = async (id: string) =>
  (await db.query<Record<string, unknown>>(`SELECT * FROM jobs WHERE id = $1`, [id])).rows[0] ?? {};

beforeAll(async () => {
  pg = new PGlite();
  for (const f of readdirSync(MIG)
    .filter((x) => x.endsWith('.sql'))
    .sort())
    for (const s of readFileSync(join(MIG, f), 'utf8').split('--> statement-breakpoint'))
      if (s.trim()) await pg.exec(s);
  db = pg as unknown as SqlClient;
  await db.query(`INSERT INTO users (id, email, name, role) VALUES ('u1', 'a@x.vn', 'A', 'creator')`);
  await db.query(`INSERT INTO games (id, name, owner_id) VALUES ('g1', 'G1', 'u1')`);
  objects = new ObjectStore(mkdtempSync(join(tmpdir(), 'gs-wk-obj-')));
  w = new Worker({
    id: 'w1',
    host: 'test',
    version: '0',
    db,
    objects,
    engineBin: ['node', FAKE],
    workRoot: mkdtempSync(join(tmpdir(), 'gs-wk-')),
    log: () => undefined,
    heartbeatMs: 50,
    killAfterMs: 500,
    locateOutput: (b) => b, // engine giả: cả build/ là gói
  });
  await w.start(); // doctor giả đạt → ready, nhưng test dùng drain() thay vì vòng nền
  await w.stop();
});
afterAll(async () => pg.close());

describe('lệnh cố định', () => {
  it('argv theo loại, không shell, kiểm zone/tier', () => {
    expect(commandFor('build', { zone: 'z1', tier: 'vua', skipBake: true }, '/g')).toEqual([
      'build',
      '--game',
      '/g',
      '--json',
      '--zone',
      'z1',
      '--tier',
      'vua',
      '--skip-bake',
    ]);
    expect(commandFor('build', { stale: true }, '/g')).toEqual(['build', '--game', '/g', '--json', '--stale']);
    expect(() => commandFor('build', { zone: 'z1;rm -rf /' }, '/g')).toThrow();
    expect(commandFor('publish', {}, '/g')).toEqual(['publish', '--game', '/g', '--json']);
    expect(() => commandFor('asset', {}, '/g')).toThrow();
    expect(outcomeOf(0, false)).toBe('ok');
    expect(outcomeOf(4, false)).toBe('fail_data');
    expect(outcomeOf(5, false)).toBe('fail_env');
    expect(outcomeOf(null, true)).toBe('cancelled');
    expect(parseProgress('[terrain.mesh@z1] 40% x')).toEqual({
      step: 'terrain.mesh',
      zone: 'z1',
      state: 'chay',
      pct: 40,
    });
  });
});

describe('worker', () => {
  it('worker_status ready sau doctor', async () => {
    const r = await db.query<{ ready: boolean }>(`SELECT ready FROM worker_status WHERE worker_id = 'w1'`);
    expect(r.rows[0]?.ready).toBe(true);
  });

  it('nhận theo ưu tiên; build xong: Xong, output, báo cáo, dung lượng, thông báo; lần hai dùng cache', async () => {
    await addJob('j-lo', 'build', { id: 'g1', v: 1 }, { priority: 10 });
    await addJob('j-hi', 'build', { id: 'g1', v: 2 }, { priority: 90 });
    const first = await claim(db, 'w1', ['build']);
    expect(first?.id).toBe('j-hi');
    await db.query(`UPDATE jobs SET status = 'Cho' WHERE id = 'j-hi'`);
    expect(await w.drain()).toBe(2);
    const hi = await job('j-hi');
    expect(hi).toMatchObject({ status: 'Xong', result: 'ok', output_ref: 'private/builds/g1/j-hi' });
    expect((hi['progress'] as { pct: number }).pct).toBe(100);
    expect(await objects.size('private/builds/g1/j-hi/manifest.json')).toBeGreaterThan(0);
    expect(await objects.size('private/cache/g1/build/cache/index.json')).toBeGreaterThan(0);
    expect((await job('j-lo'))['cache_hits']).toBe(1); // chạy sau j-hi: chỉ mục cache đã có
    const rep = await db.query(`SELECT step FROM job_reports WHERE job_id = 'j-hi'`);
    expect(rep.rows).toHaveLength(1);
    const su = await db.query<{ bytes: string }>(`SELECT bytes FROM storage_usage WHERE game_id = 'g1'`);
    expect(Number(su.rows[0]?.bytes)).toBeGreaterThan(0);
    const n = await db.query<{ kind: string }>(`SELECT kind FROM notifications WHERE user_id = 'u1'`);
    expect(n.rows.map((r) => r.kind)).toContain('job_done');
  });

  it('lỗi dữ liệu (thoát 4) → Loi fail_data, không thử lại', async () => {
    await addJob('j-data', 'build', { id: 'g1', fake: { exit: 4 } });
    await w.drain();
    expect(await job('j-data')).toMatchObject({ status: 'Loi', result: 'fail_data', attempt: 0 });
  });

  it('bỏ bake khi chưa có bake cũ → worker chạy kèm bake; có bake cũ → giữ --skip-bake (T-0096)', async () => {
    await objects.remove('private/cache/g1/build');
    await addJob('j-nobake', 'build', { id: 'g1' }, { params: { zone: 'z1', tier: 'vua', skipBake: true } });
    await w.drain();
    expect(await job('j-nobake')).toMatchObject({ status: 'Xong', result: 'ok' });
    const at = '2026-12-10T00:00:00.000Z';
    const idx = [
      {
        step: 'lighting.bake',
        zone: 'z1',
        tier: 'vua',
        inputHash: `sha256:${'a'.repeat(64)}`,
        outputHash: `sha256:${'b'.repeat(64)}`,
        at,
        durationS: 1,
        ok: true,
      },
    ];
    await objects.put('private/cache/g1/build/cache/index.json', Buffer.from(JSON.stringify(idx)));
    await addJob('j-skip', 'build', { id: 'g1' }, { params: { zone: 'z1', tier: 'vua', skipBake: true } });
    await w.drain();
    expect(await job('j-skip')).toMatchObject({ status: 'Loi', result: 'fail_data' }); // cờ được giữ: engine giả thoát 4
  });

  it('lỗi môi trường (thoát 5) → về Cho trễ 30 s, tối đa 2 lần rồi Loi fail_env', async () => {
    await addJob('j-env', 'build', { id: 'g1', fake: { exit: 5 } });
    await w.drain();
    expect(await job('j-env')).toMatchObject({ status: 'Cho', attempt: 1 });
    for (const a of [2, 2]) {
      await db.query(`UPDATE jobs SET run_after = now() WHERE id = 'j-env'`);
      await w.drain();
      expect((await job('j-env'))['attempt']).toBe(a);
    }
    expect(await job('j-env')).toMatchObject({ status: 'Loi', result: 'fail_env' });
  });

  it('huỷ khi đang chạy → SIGTERM → DaHuy', async () => {
    await addJob('j-cancel', 'build', { id: 'g1', fake: { sleepMs: 5000 } });
    const run = w.drain();
    await new Promise((r) => setTimeout(r, 300));
    await db.query(`UPDATE jobs SET cancel_requested = true WHERE id = 'j-cancel'`);
    await run;
    expect(await job('j-cancel')).toMatchObject({ status: 'DaHuy', result: 'cancelled' });
  });

  it('loại chưa hỗ trợ (asset) → fail_data; worker chết → lease hết hạn → về Cho', async () => {
    await addJob('j-pub', 'asset', { id: 'g1' }, { params: {} });
    await w.drain();
    expect(await job('j-pub')).toMatchObject({ status: 'Loi', result: 'fail_data' });
    await addJob('j-dead', 'build', { id: 'g1' });
    await claim(db, 'w-chet', ['build']);
    await db.query(`UPDATE jobs SET lease_until = now() - interval '1 second' WHERE id = 'j-dead'`);
    expect(await sweepExpired(db)).toBe(1);
    expect(await job('j-dead')).toMatchObject({ status: 'Cho', attempt: 1 });
    await db.query(`UPDATE jobs SET status = 'DaHuy' WHERE id = 'j-dead'`);
  });

  it('nâng cấp → upgrade_candidates cho, có snapshot dữ liệu ứng viên', async () => {
    await addJob('j-up', 'upgrade', { id: 'g1', engineVersion: '0.1.0' }, { params: { baseVersion: 1 } });
    await w.drain();
    expect(await job('j-up')).toMatchObject({ status: 'Xong' });
    const c = await db.query<{ status: string; candidate_ref: string }>(`SELECT * FROM upgrade_candidates`);
    expect(c.rows[0]?.status).toBe('cho');
    const snap = (await objects.getSnapshot(c.rows[0]?.candidate_ref ?? '')) as {
      data: Record<string, { engineVersion: string }>;
    };
    expect(snap.data['game.json']?.engineVersion).toBe('0.2.0');
  });

  it('doctor không đạt → ready=false, không nhận job (FR-WEB-45)', async () => {
    process.env['FAKE_DOCTOR_EXIT'] = '5';
    const bad = new Worker({
      id: 'w-bad',
      host: 't',
      version: '0',
      db,
      objects,
      engineBin: ['node', FAKE],
      workRoot: tmpdir(),
      log: () => undefined,
    });
    await bad.start();
    await bad.stop();
    delete process.env['FAKE_DOCTOR_EXIT'];
    const r = await db.query<{ ready: boolean }>(`SELECT ready FROM worker_status WHERE worker_id = 'w-bad'`);
    expect(r.rows[0]?.ready).toBe(false);
  });

  it('purge: game thùng rác quá 30 ngày → job purge → xoá game và kho', async () => {
    await db.query(`UPDATE games SET status = 'DaXoa', deleted_at = now() - interval '31 days' WHERE id = 'g1'`);
    await w.housekeeping();
    await w.drain();
    expect((await db.query(`SELECT id FROM games WHERE id = 'g1'`)).rows).toHaveLength(0);
    expect(await objects.list('private/builds/g1')).toEqual([]);
  });
});
