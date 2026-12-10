// T-0089, T-0092: job publish (bản bất biến, QA nhẹ, publications, n tăng, ảnh dữ liệu nguồn không công khai) và
// export (zip đọc lại được bằng logic `engine import`, manifest-goi.json sha256, asset + provenance).
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { checkImport, readSource } from '@gamestudio/cli/lib';
import { ObjectStore } from '@gamestudio/web-shared/node';

import { registryDirs } from './game-assets.js';
import type { SqlClient } from './queue.js';
import { Worker } from './worker.js';

const MIG = join(import.meta.dirname, '../../api/drizzle');
const FAKE = join(import.meta.dirname, 'fixtures/fake-engine.mjs');
const TEMPLATE = join(import.meta.dirname, '../../../games/_template/data');
let pg: PGlite;
let db: SqlClient;
let objects: ObjectStore;
let w: Worker;

async function addJob(id: string, type: string, data: Record<string, unknown>, params: object = {}) {
  const ref = await objects.putSnapshot({
    gameId: 'g1',
    dataVersion: 1,
    data,
    brief: { n: 1, md: '# Brief', brief: { title: 'G1' }, confirmed: true },
  });
  await db.query(
    `INSERT INTO jobs (id, game_id, type, params, requested_by, priority, data_version, data_hash, snapshot_ref)
     VALUES ($1, 'g1', $2, $3::jsonb, 'u1', 50, 1, 'h1', $4)`,
    [id, type, JSON.stringify(params), ref],
  );
}
const job = async (id: string) =>
  (await db.query<Record<string, unknown>>(`SELECT * FROM jobs WHERE id = $1`, [id])).rows[0] ?? {};
const pubs = async () =>
  (await db.query<Record<string, unknown>>(`SELECT * FROM publications WHERE game_id = 'g1' ORDER BY n`)).rows;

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
  objects = new ObjectStore(mkdtempSync(join(tmpdir(), 'gs-wk4-obj-')));
  w = new Worker({
    id: 'w4',
    host: 'test',
    version: '0',
    db,
    objects,
    engineBin: ['node', FAKE],
    workRoot: mkdtempSync(join(tmpdir(), 'gs-wk4-')),
    log: () => undefined,
    heartbeatMs: 50,
    skipDoctor: true,
  });
});
afterAll(async () => pg.close());

describe('job publish', () => {
  it('bản 1 đạt: public/play/<publicId>/ có credits.json, publish.json; ảnh dữ liệu nguồn chỉ ở private', async () => {
    await addJob(
      'p1',
      'publish',
      { 'game.json': { id: 'g1' } },
      { credits: { mo_hinh: [{ name: 'Cây', license: 'CC0' }] } },
    );
    await w.drain();
    expect(await job('p1')).toMatchObject({ status: 'Xong', result: 'ok' });
    const [p] = await pubs();
    expect(p).toMatchObject({ n: 1, not_met: false });
    expect(p?.['confirmed_at']).not.toBeNull();
    const files = await objects.files(`public/play/${String(p?.['public_id'])}`);
    expect(files).toEqual(['credits.json', 'manifest.json', 'publish.json']);
    const pj = JSON.parse(String(await objects.get(`public/play/${String(p?.['public_id'])}/publish.json`)));
    expect(pj).toMatchObject({ publishVersion: 1, notMet: false, qa: { result: 'Pass' }, credits: 'credits.json' });
    expect(await objects.files('private/publish/g1/1')).toEqual(['.source-data.json.zst', 'publish.json']);
  });

  it('bản 2 QA Fail: n = 2, có thay đổi so với bản 1, chưa xác nhận khi chưa acceptNotMet (FR-WEB-37, 64)', async () => {
    await addJob('p2', 'publish', { 'game.json': { id: 'g1', fake: { qa: 'fail' } } });
    await w.drain();
    const p = (await pubs())[1];
    expect(p).toMatchObject({ n: 2, not_met: true, confirmed_at: null });
    expect(p?.['changes']).toEqual([{ kind: 'npc', id: 'a', op: 'sua' }]);
    expect(p?.['previous_id']).toBe((await pubs())[0]?.['id']);
    expect((p?.['qa'] as { reasons: string[] }).reasons).toEqual(['v1: fail']);
  });

  it('QA không chạy được → chưa đạt; acceptNotMet → xác nhận ngay', async () => {
    await addJob('p3', 'publish', { 'game.json': { id: 'g1', fake: { qaExit: 3 } } }, { acceptNotMet: true });
    await w.drain();
    const p = (await pubs())[2];
    expect(p).toMatchObject({ n: 3, not_met: true });
    expect(p?.['confirmed_at']).not.toBeNull();
    expect((p?.['qa'] as { result: string }).result).toBe('chua_chay');
  });
});

describe('job export', () => {
  it('zip đọc lại được bằng engine import: data, brief, asset + provenance, sha256 khớp manifest', async () => {
    const tpl = Object.fromEntries(
      ['game.json', 'world.json', 'budgets.json', 'palette.json'].map((f) => [
        f,
        JSON.parse(readFileSync(join(TEMPLATE, f), 'utf8')),
      ]),
    );
    const gj = { ...(tpl['game.json'] as object), id: 'g1' };
    await objects.put('private/assets/g1/cay/1/cay.glb', Buffer.from([1, 2, 3]));
    await db.query(
      `INSERT INTO assets (game_id, asset_id, version, name, kind, status, source, object_key)
       VALUES ('g1', 'cay', 1, 'Cây', 'model', 'DaDuyet', '{"origin":"generator","license":"CC0"}', 'private/assets/g1/cay/1')`,
    );
    await addJob('e1', 'export', { ...tpl, 'game.json': gj });
    await w.drain();
    const j = await job('e1');
    expect(j).toMatchObject({ status: 'Xong', output_ref: 'private/exports/g1/e1.zip' });
    const dir = mkdtempSync(join(tmpdir(), 'gs-exp-'));
    const zip = join(dir, 'g.zip');
    writeFileSync(zip, (await objects.get('private/exports/g1/e1.zip')) as Buffer);
    const src = readSource(zip);
    if (!src.ok) throw new Error(src.problem.message);
    expect([...src.files.keys()]).toContain('assets/cay/1/cay.glb.provenance.json');
    const man = JSON.parse(src.files.get('manifest-goi.json')?.read().toString('utf8') ?? '{}');
    expect(man).toMatchObject({ schema: 'manifest-goi/1', gameId: 'g1', dataHash: 'h1' });
    const { report } = checkImport(src.files, { engineVersion: '0.1.0', existingIds: [] });
    expect(report.problems).toEqual([]);
    expect(report).toMatchObject({ result: 'ok', gameId: 'g1', hasBrief: true });
    expect(report.assets.missingProvenance).toEqual([]);
  });

  it('game nhập từ engine: build có registry + asset đúng thư mục; export giữ bố cục engine (T-0097)', async () => {
    const reg = {
      schema: 'asset-registry/1',
      assets: [
        { id: 'khoi', version: 2, kind: 'model', license: 'own', files: { lod0: 'models/khoi/v2/lod0.glb' } },
        { id: 'xau', version: 1, files: { lod0: '../../thoat/v1/x.glb' } },
      ],
    };
    expect([...registryDirs(reg)]).toEqual([['khoi@2', ['models/khoi/v2']]]);
    await objects.put('private/assets/g1/_meta/registry.json', JSON.stringify(reg));
    await objects.put('private/assets/g1/_meta/provenance/khoi@2.json', '{"type":"generator"}');
    await objects.put('private/assets/g1/khoi/2/lod0.glb', Buffer.from([9]));
    await db.query(
      `INSERT INTO assets (game_id, asset_id, version, name, kind, status, source, object_key)
       VALUES ('g1', 'khoi', 2, 'khoi', 'model', 'DaDuyet', '{"origin":"generator","license":"own"}', 'private/assets/g1/khoi/2')`,
    );
    const need = ['registry.json', 'provenance/khoi@2.json', 'models/khoi/v2/lod0.glb'];
    await addJob('b-eng', 'build', { 'game.json': { id: 'g1', fake: { needAssets: need } } }, { zone: 'z1' });
    await w.drain();
    expect(await job('b-eng')).toMatchObject({ status: 'Xong', result: 'ok' });

    const tpl = Object.fromEntries(
      ['game.json', 'world.json', 'budgets.json', 'palette.json'].map((f) => [
        f,
        JSON.parse(readFileSync(join(TEMPLATE, f), 'utf8')),
      ]),
    );
    await addJob('e2', 'export', { ...tpl, 'game.json': { ...(tpl['game.json'] as object), id: 'g1' } });
    await w.drain();
    const dir = mkdtempSync(join(tmpdir(), 'gs-exp2-'));
    writeFileSync(join(dir, 'g.zip'), (await objects.get('private/exports/g1/e2.zip')) as Buffer);
    const src = readSource(join(dir, 'g.zip'));
    if (!src.ok) throw new Error(src.problem.message);
    const keys = [...src.files.keys()];
    for (const k of need) expect(keys).toContain(`assets/${k}`);
    const { report } = checkImport(src.files, { engineVersion: '0.1.0', existingIds: [] });
    expect(report.assets.missingProvenance).toEqual([]);
  });
});
