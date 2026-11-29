// T-0032 (MOD-CLI-05 packager/src/publish.ts, PSC-CLI-03, PSC-CLI-08; FR-CLI-05, 12; DTO-RTM-03 publish/1; AC-CR01-06).
// Xuất bản cục bộ: chép đầu ra packager vào publish/<n+1>/ (không ghi đè bản cũ), kèm .source-data.json.zst (dữ liệu
// chuẩn hoá để so lần sau) và publish.json. Quét bí mật và đẩy lên poc/web do lệnh CLI làm (cần công cụ ngoài, hỏi Huy).
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib';

import { canonicalize } from '@gamestudio/schema';

import type { fileRef } from './manifest.js';
import { diffPublish, type PublishChange } from './publish-diff.js';

export const SOURCE_SNAPSHOT = '.source-data.json.zst';
export const MAX_CHANGES = 200; // CFG-CLI-02

export interface PublishInput {
  /** Đầu ra bước packager (manifest.json…). */
  packDir: string;
  /** games/<id>/publish */
  publishRoot: string;
  data: Readonly<Record<string, unknown>>;
  dataVersion: number;
  publishedAt: string;
  dev?: boolean;
}

export interface PublishJson {
  schema: 'publish/1';
  gameId: string;
  publishVersion: number;
  previousVersion?: number;
  publishedAt: string;
  engineVersion: string;
  schemaVersion: number;
  dataHash: string;
  dataVersion: number;
  tiers: string[];
  qa: { result: 'chua_chay'; reportRef: null };
  notMet: boolean;
  dev: boolean;
  dialogueAi: false;
  credits: ReturnType<typeof fileRef> | null;
  changes: PublishChange[];
  changesMore?: number;
}

/** Số bản lớn nhất đã có trong publish/ (0 khi chưa có). */
export function latestPublish(root: string): number {
  if (!existsSync(root)) return 0;
  return readdirSync(root)
    .filter((n) => /^[1-9]\d*$/.test(n) && existsSync(join(root, n, 'publish.json')))
    .reduce((m, n) => Math.max(m, Number(n)), 0);
}

export function readSnapshot(dir: string): Record<string, unknown> | undefined {
  const p = join(dir, SOURCE_SNAPSHOT);
  if (!existsSync(p)) return undefined;
  return JSON.parse(zstdDecompressSync(readFileSync(p)).toString('utf8')) as Record<string, unknown>;
}

export function publishGame(i: PublishInput): { dir: string; json: PublishJson } {
  const manifest = JSON.parse(readFileSync(join(i.packDir, 'manifest.json'), 'utf8')) as {
    gameId: string;
    engineVersion: string;
    schemaVersion: number;
    dataHash: string;
    tiers: string[];
  };
  const prevN = latestPublish(i.publishRoot);
  const n = prevN + 1;
  const dir = join(i.publishRoot, String(n));
  const tmp = `${dir}.tmp`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(i.publishRoot, { recursive: true });
  cpSync(i.packDir, tmp, { recursive: true, filter: (src) => !src.endsWith('report.json') });
  writeFileSync(join(tmp, SOURCE_SNAPSHOT), zstdCompressSync(Buffer.from(canonicalize(i.data), 'utf8')));

  const prev = prevN > 0 ? readSnapshot(join(i.publishRoot, String(prevN))) : undefined;
  const diff = prev ? diffPublish(prev, i.data, MAX_CHANGES) : { changes: [], more: 0 };
  const json: PublishJson = {
    schema: 'publish/1',
    gameId: manifest.gameId,
    publishVersion: n,
    ...(prevN > 0 ? { previousVersion: prevN } : {}),
    publishedAt: i.publishedAt,
    engineVersion: manifest.engineVersion,
    schemaVersion: manifest.schemaVersion,
    dataHash: manifest.dataHash,
    dataVersion: i.dataVersion,
    tiers: manifest.tiers,
    qa: { result: 'chua_chay', reportRef: null },
    notMet: false,
    dev: i.dev ?? false,
    dialogueAi: false,
    credits: null,
    changes: diff.changes,
    ...(diff.more > 0 ? { changesMore: diff.more } : {}),
  };
  writeFileSync(join(tmp, 'publish.json'), `${JSON.stringify(json, null, 2)}\n`);
  renameSync(tmp, dir);
  return { dir, json };
}
