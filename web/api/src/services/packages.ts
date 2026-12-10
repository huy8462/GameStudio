// Nhập gói game (FR-WEB-66, 67, 69; FR-INT-32 phần web; PSC-WEB-22; EP-WEB-53; AC-CR01-11). Kiểm bằng đúng logic
// `engine import` (@gamestudio/cli/lib readSource + checkImport, không ghi gì) rồi lưu import_checks (token 24 giờ, một
// lần). Gói có manifest-goi.json (FR-WEB-34) thì kiểm sha256 từng tệp. Asset thiếu provenance vào ChoDuyet. T-0092.
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { and, eq } from 'drizzle-orm';

import { checkImport, ENGINE_VERSION, readSource, type ImportReport, type SourceFile } from '@gamestudio/cli/lib';
import {
  AppError,
  PACKAGE_MANIFEST,
  type ImportProblem,
  type ImportValidateRes,
  type PackageManifest,
} from '@gamestudio/web-shared';

import { briefVersions, games, importChecks } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import { authorizeGame } from '../http/guards.js';
import type { SessionUser } from '../http/types.js';
import { audit } from './audit.js';
import { diffData } from './diff.js';
import { createGame, freeGameId, loadGame } from './games.js';
import { checkGameQuota } from './quota.js';
import { storeAssets, storeBrief } from './package-store.js';
import { uploadKey } from './uploads.js';
import { filePatch, readHead } from './versions.js';
import { writeData } from './data-write.js';

type Ctx = { ip: string; requestId: string };
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const TTL_MS = 24 * 3600_000;

interface Pkg {
  files: Map<string, SourceFile>;
  report: ImportReport;
  data: Record<string, unknown>;
}

/** Đọc zip đã tải lên → kiểm. Tệp tạm xoá ngay. */
async function readPackage(d: AppDeps, uploadId: string, into?: string): Promise<Pkg> {
  const buf = await d.objects.get(`${uploadKey(uploadId)}.zip`);
  if (!buf) throw new AppError('ERR-GEN-404');
  const dir = mkdtempSync(join(tmpdir(), 'gs-import-'));
  try {
    const p = join(dir, 'goi.zip');
    writeFileSync(p, buf);
    const src = readSource(p);
    const fail = (pr: ImportProblem): Pkg => ({
      files: new Map(),
      data: {},
      report: {
        schema: 'import/1',
        result: 'chan',
        gameId: null,
        engineVersion: null,
        schemaVersion: null,
        hasBrief: false,
        counts: { zones: 0, npcs: 0, animals: 0, assets: 0 },
        assets: { missingProvenance: [], pendingReview: [] },
        problems: [pr],
      },
    });
    if (!src.ok) return fail(src.problem);
    // Đọc hết vào bộ nhớ trước khi xoá thư mục tạm (SourceFile.read đọc lười).
    const files = new Map<string, SourceFile>();
    for (const [k, f] of src.files) {
      const b = f.read();
      files.set(k, { size: b.length, read: () => b });
    }
    const man = files.get(PACKAGE_MANIFEST);
    const problems: ImportProblem[] = [];
    if (man) {
      files.delete(PACKAGE_MANIFEST);
      try {
        const m = JSON.parse(man.read().toString('utf8')) as PackageManifest;
        for (const e of m.files ?? []) {
          const f = files.get(e.path);
          if (!f)
            problems.push({ code: 'ERR-WEB-14', path: e.path, message: 'Thiếu tệp ghi trong manifest-goi.json.' });
          else if (sha(f.read()) !== e.sha256)
            problems.push({ code: 'ERR-WEB-14', path: e.path, message: 'Sai sha256 so với manifest-goi.json.' });
        }
      } catch {
        problems.push({ code: 'ERR-WEB-14', path: PACKAGE_MANIFEST, message: 'manifest-goi.json hỏng.' });
      }
    }
    const { report, data } = checkImport(files, {
      engineVersion: ENGINE_VERSION,
      existingIds: into ? [into] : [],
      ...(into ? { into } : {}),
    });
    if (problems.length) {
      report.problems.push(...problems);
      report.result = 'chan';
    }
    return { files, report, data: data as Record<string, unknown> };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** EP-WEB-53 validate: trả báo cáo trước khi ghi + importToken. into = gameId khi nhập vào game đã có. */
export async function validateImport(
  d: AppDeps,
  u: SessionUser,
  body: { uploadId?: unknown; into?: unknown },
): Promise<ImportValidateRes> {
  const uploadId = typeof body.uploadId === 'string' ? body.uploadId : '';
  const into = typeof body.into === 'string' ? body.into : undefined;
  if (into) await authorizeGame(d, u, into, 'game.import_into');
  const { report } = await readPackage(d, uploadId, into);
  const token = randomBytes(16).toString('base64url');
  const exp = new Date(d.now() + TTL_MS);
  await d.db.insert(importChecks).values({
    tokenHash: sha(token),
    uploadId,
    uploadedBy: u.id,
    report,
    gameId: into ?? null,
    expiresAt: exp,
  });
  const exists = report.gameId
    ? (await d.db.select({ id: games.id }).from(games).where(eq(games.id, report.gameId))).length > 0
    : false;
  return {
    importToken: token,
    result: report.result,
    gameId: report.gameId,
    gameIdExists: exists,
    hasBrief: report.hasBrief,
    counts: report.counts,
    missingProvenance: report.assets.missingProvenance,
    problems: report.problems,
    expiresAt: exp.toISOString(),
  };
}

async function takeCheck(d: AppDeps, u: SessionUser, token: unknown, into: string | null, consume: boolean) {
  const t = typeof token === 'string' ? token : '';
  const c = (
    await d.db
      .select()
      .from(importChecks)
      .where(eq(importChecks.tokenHash, sha(t)))
      .limit(1)
  )[0];
  const bad = (lyDo: string) => new AppError('ERR-WEB-14', { lyDo });
  if (!c || c.uploadedBy !== u.id) throw bad('importToken không hợp lệ');
  if (c.usedAt || c.expiresAt.getTime() < d.now()) throw bad('importToken đã dùng hoặc hết hạn');
  if ((c.gameId ?? null) !== into) throw bad('gameId không khớp');
  if ((c.report as ImportReport).result === 'chan') throw bad('gói bị chặn ở bước kiểm');
  if (consume)
    await d.db
      .update(importChecks)
      .set({ usedAt: new Date(d.now()) })
      .where(eq(importChecks.tokenHash, c.tokenHash));
  return c;
}

/** EP-WEB-53 import: game mới DangLam, GameVersion 1 nguồn import (FR-WEB-66, 67). */
export async function importNew(
  d: AppDeps,
  u: SessionUser,
  body: { importToken?: unknown },
  ctx: Ctx,
): Promise<{ gameId: string; version: 1; briefStatus: string; pendingAssets: number }> {
  await checkGameQuota(d, u.id);
  const c = await takeCheck(d, u, body.importToken, null, true);
  const pkg = await readPackage(d, c.uploadId);
  if (pkg.report.result === 'chan' || !pkg.report.gameId) throw new AppError('ERR-WEB-14', { lyDo: 'gói bị chặn' });
  const gj = pkg.data['game.json'] as { title?: unknown } | undefined;
  const id = await d.db.transaction(async (tx) => {
    const gid = await freeGameId(tx as never, pkg.report.gameId as string);
    const data = gid === pkg.report.gameId ? pkg.data : { ...pkg.data, 'game.json': { ...(gj as object), id: gid } };
    await createGame(tx as never, d, u.id, {
      id: gid,
      name: typeof gj?.title === 'string' ? gj.title : gid,
      data,
      source: 'import',
      summary: 'Nhập từ gói',
    });
    return gid;
  });
  const missing = new Set(pkg.report.assets.missingProvenance);
  await storeAssets(d, id, pkg.files, missing);
  const briefStatus = await storeBrief(d, u, id, pkg.files);
  await d.objects.remove(`${uploadKey(c.uploadId)}.zip`);
  await audit(d, {
    userId: u.id,
    action: 'game_import',
    objectType: 'game',
    objectId: id,
    after: { briefStatus },
    ...ctx,
  });
  return { gameId: id, version: 1, briefStatus, pendingAssets: missing.size };
}

/** EP-WEB-53 import vào game có sẵn: lần 1 trả diff; confirm → GameVersion mới nguồn import (FR-WEB-69). */
export async function importInto(
  d: AppDeps,
  u: SessionUser,
  gameId: string,
  body: { importToken?: unknown; baseVersion?: unknown; confirm?: unknown },
  ctx: Ctx,
): Promise<{ diff?: ReturnType<typeof diffData>; version?: number }> {
  const { game } = await authorizeGame(d, u, gameId, 'game.import_into');
  const confirm = body.confirm === true;
  const c = await takeCheck(d, u, body.importToken, gameId, confirm);
  const pkg = await readPackage(d, c.uploadId, gameId);
  if (pkg.report.gameId !== gameId) throw new AppError('ERR-WEB-14', { lyDo: 'gameId không khớp' });
  const head = await readHead(d.db, gameId);
  if (!confirm) return { diff: diffData(head.data, pkg.data) };
  const base = Number(body.baseVersion);
  const r = await d.db.transaction(async (tx) =>
    writeData(tx as never, d, u, game, {
      baseVersion: base,
      patch: filePatch(head.data, pkg.data),
      source: 'import',
      summary: 'Cập nhật từ gói',
    }),
  );
  await storeAssets(d, gameId, pkg.files, new Set(pkg.report.assets.missingProvenance));
  await d.objects.remove(`${uploadKey(c.uploadId)}.zip`);
  await audit(d, {
    userId: u.id,
    action: 'game_import_into',
    objectType: 'game',
    objectId: gameId,
    after: { version: r.version },
    ...ctx,
  });
  return { version: r.version };
}

/** Game của người gọi có brief chưa? (FR-WEB-67: bảng Tiến độ đặt "Xác nhận brief"). */
export async function briefState(d: AppDeps, gameId: string): Promise<string> {
  const b = (
    await d.db
      .select({ s: briefVersions.status })
      .from(briefVersions)
      .where(and(eq(briefVersions.gameId, gameId)))
  ).map((x) => x.s);
  return b.includes('DaXacNhan') ? 'DaXacNhan' : b.length ? 'ChoXacNhan' : 'ChuaCo';
}
export { loadGame };
