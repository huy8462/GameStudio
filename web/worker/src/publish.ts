// Job publish và export trong worker (PSC-WEB-09, 10, 21; FR-WEB-34, 37, 39, 64; FR-AST-30). T-0089, T-0092.
// publish: khôi phục bản xuất bản trước (publish.json + ảnh dữ liệu nguồn) để engine tính thay đổi và số n+1 → `engine
// publish` → QA nhẹ (`engine qa --visual`) → chép bản bất biến vào public/play/<publicId>/ (bỏ ảnh dữ liệu nguồn) kèm
// credits.json → hàng publications. export: dựng games/<id>/ (data, brief, assets + provenance) + manifest-goi.json → zip.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { ulid } from 'ulid';

import type { JobSnapshot } from '@gamestudio/web-shared';
import { writeZip, type ObjectStore, type ZipInput } from '@gamestudio/web-shared/node';

import { assetMetaKey, registryDirs } from './game-assets.js';
import type { JobRow, SqlClient } from './queue.js';
import { runEngine } from './run-engine.js';

const SNAP = '.source-data.json.zst';

/** Phần WorkerDeps cần ở đây (tránh vòng phụ thuộc với runner.ts). */
interface WorkerDeps {
  db: SqlClient;
  objects: ObjectStore;
  engineBin: string[];
}

interface PublishJson {
  publishVersion: number;
  engineVersion: string;
  dataVersion: number;
  changes?: unknown[];
  changesMore?: number;
  [k: string]: unknown;
}

/** Trước engine publish: đặt bản trước vào <game>/publish/<n>/ (chỉ publish.json + ảnh dữ liệu). */
export async function restorePrevious(w: WorkerDeps, j: JobRow, gameDir: string): Promise<void> {
  const r = await w.db.query<{ n: number }>(`SELECT max(n) AS n FROM publications WHERE game_id = $1`, [j.game_id]);
  const n = r.rows[0]?.n;
  if (!n) return;
  await w.objects.getDir(`private/publish/${j.game_id}/${n}`, join(gameDir, 'publish', String(n)));
}

/** QA nhẹ trên gói vừa xuất bản; không chạy được → chưa đạt (lý do ghi rõ). */
async function qaLight(w: WorkerDeps, gameDir: string, cwd: string): Promise<{ result: string; reasons: string[] }> {
  const r = await runEngine({
    bin: w.engineBin,
    argv: ['qa', '--game', gameDir, '--visual', '--json'],
    cwd,
    signal: new AbortController().signal,
    onProgress: () => undefined,
  });
  const rep = r.report as { result?: string; views?: { id?: string; status?: string }[] } | null;
  if (r.code !== 0 && r.code !== 1)
    return {
      result: 'chua_chay',
      reasons: [`QA nhẹ không chạy được (thoát ${r.code}): ${r.tail.slice(-1).join('')}`.slice(0, 300)],
    };
  const bad = (rep?.views ?? []).filter((v) => /fail/i.test(v.status ?? '')).map((v) => `${v.id ?? '?'}: ${v.status}`);
  const fail = r.code === 1 || /fail/i.test(rep?.result ?? '') || bad.length > 0;
  return { result: fail ? 'Fail' : 'Pass', reasons: bad };
}

/** Sau engine publish thoát 0: ghi bản bất biến + publications. Trả khoá đầu ra. */
export async function afterPublish(
  w: WorkerDeps,
  j: JobRow,
  gameDir: string,
  cwd: string,
  report: unknown,
): Promise<string> {
  const pj = (report as { publish?: PublishJson } | null)?.publish;
  if (!pj) throw new Error('engine publish không trả publish.json');
  const dir = join(gameDir, 'publish', String(pj.publishVersion));
  const qa = await qaLight(w, gameDir, cwd);
  const notMet = qa.result !== 'Pass';
  const credits = j.params.credits ?? {};
  const full = {
    ...pj,
    qa: { result: qa.result, reportRef: null, reasons: qa.reasons },
    notMet,
    credits: 'credits.json',
  };
  writeFileSync(join(dir, 'publish.json'), `${JSON.stringify(full, null, 2)}\n`);
  writeFileSync(join(dir, 'credits.json'), `${JSON.stringify(credits, null, 2)}\n`);
  // Ảnh dữ liệu nguồn chỉ giữ riêng tư (diff lần sau), không công khai.
  const keep = join(cwd, 'keep');
  mkdirSync(keep, { recursive: true });
  writeFileSync(join(keep, 'publish.json'), readFileSync(join(dir, 'publish.json')));
  if (existsSync(join(dir, SNAP))) {
    writeFileSync(join(keep, SNAP), readFileSync(join(dir, SNAP)));
    rmSync(join(dir, SNAP));
  }
  const publicId = ulid();
  await w.objects.putDir(`public/play/${publicId}`, dir);
  await w.objects.putDir(`private/publish/${j.game_id}/${pj.publishVersion}`, keep);
  const prev = await w.db.query<{ id: string }>(
    `SELECT id FROM publications WHERE game_id = $1 ORDER BY n DESC LIMIT 1`,
    [j.game_id],
  );
  const confirmed = !notMet || j.params.acceptNotMet === true;
  await w.db.query(
    `INSERT INTO publications (id, public_id, game_id, n, job_id, data_version, publish_json, not_met, qa, confirmed_at,
        credits, changes, changes_more, previous_id, created_by, created_at)
     VALUES ($1, $2, $3, (SELECT coalesce(max(n), 0) + 1 FROM publications WHERE game_id = $3), $4, $5, $6::jsonb, $7,
        $8::jsonb, CASE WHEN $9 THEN now() ELSE NULL END, $10::jsonb, $11::jsonb, $12, $13, $14, now())`,
    [
      ulid(),
      publicId,
      j.game_id,
      j.id,
      j.data_version,
      JSON.stringify(full),
      notMet,
      JSON.stringify({ result: qa.result, reasons: qa.reasons }),
      confirmed,
      JSON.stringify(credits),
      JSON.stringify((pj.changes ?? []).slice(0, 200)),
      pj.changesMore ?? 0,
      prev.rows[0]?.id ?? null,
      j.requested_by,
    ],
  );
  return `public/play/${publicId}`;
}

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

function provType(origin: string, license: string): string {
  if (/gemini|elevenlabs|\bai\b/i.test(origin)) return 'ai';
  if (/^cc0/i.test(license)) return 'cc0';
  if (/generator|recipe/i.test(origin)) return 'generator';
  return 'edited';
}

/** Job export: zip games/<id>/ + manifest-goi.json → private/exports/<gameId>/<jobId>.zip (giữ 3 bản). */
export async function runExport(w: WorkerDeps, j: JobRow, snap: JobSnapshot, engineVersion: string): Promise<string> {
  const files: ZipInput[] = [];
  const add = (path: string, body: Buffer | string) =>
    files.push({ path, body: Buffer.isBuffer(body) ? body : Buffer.from(body) });
  for (const [k, v] of Object.entries(snap.data)) add(`data/${k}`, `${JSON.stringify(v, null, 2)}\n`);
  if (snap.brief) {
    const json = `${JSON.stringify(snap.brief.brief, null, 2)}\n`;
    add(`brief/v${snap.brief.n}/brief.json`, json);
    add(`brief/v${snap.brief.n}/game-brief.md`, snap.brief.md);
    add('game-brief.md', snap.brief.md);
    if (snap.brief.confirmed)
      add(`brief/v${snap.brief.n}/hash.txt`, `sha256:${createHash('sha256').update(json).digest('hex')}\n`);
  }
  const rows = await w.db.query<{
    asset_id: string;
    version: number;
    object_key: string | null;
    source: Record<string, unknown>;
    created_at: Date;
    kind: string;
  }>(
    `SELECT a.asset_id, a.version, a.object_key, a.source, a.created_at, a.kind FROM assets a
      WHERE (a.game_id = $1 OR EXISTS (SELECT 1 FROM asset_usages u WHERE u.game_id = $1 AND u.owner_game_id = a.game_id
             AND u.asset_id = a.asset_id AND u.version = a.version)) AND a.status IN ('DaDuyet', 'ChoDuyet')`,
    [j.game_id],
  );
  // T-0097: game nhập từ engine giữ bố cục engine (registry.json, provenance/, <loại>/<id>/v<n>/) để gói build lại được.
  const meta = assetMetaKey(j.game_id);
  const reg = await w.objects.get(`${meta}/registry.json`);
  let dirs = new Map<string, string[]>();
  if (reg) {
    add('assets/registry.json', reg);
    for (const f of await w.objects.files(`${meta}/provenance`)) {
      const b = await w.objects.get(`${meta}/provenance/${f}`);
      if (b) add(`assets/provenance/${f}`, b);
    }
    try {
      dirs = registryDirs(JSON.parse(reg.toString('utf8')));
    } catch {
      /* registry hỏng: xuất theo bố cục SRS-04 §6.1 */
    }
  }
  for (const a of rows.rows) {
    if (!a.object_key) continue;
    const engineDir = dirs.get(`${a.asset_id}@${a.version}`)?.[0];
    for (const rel of await w.objects.files(a.object_key)) {
      const body = await w.objects.get(`${a.object_key}/${rel}`);
      if (!body) continue;
      if (engineDir) {
        add(`assets/${engineDir}/${rel}`, body);
        continue;
      }
      const path = `assets/${a.asset_id}/${a.version}/${rel}`;
      add(path, body);
      const origin = String(a.source['origin'] ?? '');
      const license = String(a.source['license'] ?? '');
      if (license)
        add(
          `${path}.provenance.json`,
          `${JSON.stringify({ schema: 'provenance/1', assetId: a.asset_id, version: a.version, createdAt: new Date(a.created_at).toISOString(), type: provType(origin, license), kind: a.kind, origin, license, ...(a.source['author'] ? { author: a.source['author'] } : {}), ...(a.source['url'] ? { url: a.source['url'] } : {}) }, null, 2)}\n`,
        );
    }
  }
  const gj = snap.data['game.json'] as { engineVersion?: unknown } | undefined;
  const manifest = {
    schema: 'manifest-goi/1',
    gameId: j.game_id,
    dataVersion: snap.dataVersion,
    dataHash:
      (await w.db.query<{ data_hash: string }>(`SELECT data_hash FROM jobs WHERE id = $1`, [j.id])).rows[0]
        ?.data_hash ?? '',
    engineVersion: typeof gj?.engineVersion === 'string' ? gj.engineVersion : engineVersion,
    exportedAt: new Date().toISOString(),
    files: files
      .map((f) => ({ path: f.path, sha256: sha(f.body), bytes: f.body.length }))
      .sort((a, b) => a.path.localeCompare(b.path)),
  };
  add('manifest-goi.json', `${JSON.stringify(manifest, null, 2)}\n`);
  const key = `private/exports/${j.game_id}/${j.id}.zip`;
  await w.objects.put(key, writeZip(files));
  const all = (await w.objects.list(`private/exports/${j.game_id}`)).filter((n) => n.endsWith('.zip'));
  for (const old of all.slice(0, Math.max(0, all.length - 3)))
    await w.objects.remove(`private/exports/${j.game_id}/${old}`);
  return key;
}
