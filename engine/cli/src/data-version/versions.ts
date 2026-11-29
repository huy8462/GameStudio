// T-0032 (FR-INT-19 "bản vN+1", FR-CLI-12 dataVersion; DTO-RTM-03; SRS-08 phiên bản dữ liệu — phía CLI cục bộ).
// Mỗi lần build xong mà dữ liệu khác bản ghi gần nhất → thêm phiên bản: build/data-versions.json
// {schema:'data-versions/1', versions:[{n, dataHash, at}]} và bản chụp chuẩn hoá build/data/v<n>.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { canonicalize, dataHash } from '@gamestudio/schema';

import type { GameDataFiles } from '../orchestrator/game-data.js';

export interface DataVersionEntry {
  n: number;
  dataHash: string;
  at: string;
}

interface Doc {
  schema: 'data-versions/1';
  versions: DataVersionEntry[];
}

const docPath = (buildDir: string): string => join(buildDir, 'data-versions.json');
export const snapshotPath = (buildDir: string, n: number): string => join(buildDir, 'data', `v${n}.json`);

export function readVersions(buildDir: string): DataVersionEntry[] {
  const p = docPath(buildDir);
  if (!existsSync(p)) return [];
  return (JSON.parse(readFileSync(p, 'utf8')) as Doc).versions;
}

export function latestVersion(buildDir: string): DataVersionEntry | undefined {
  const v = readVersions(buildDir);
  return v[v.length - 1];
}

export function readSnapshot(buildDir: string, n: number): GameDataFiles | undefined {
  const p = snapshotPath(buildDir, n);
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as GameDataFiles) : undefined;
}

/** Ghi phiên bản mới khi dữ liệu khác bản gần nhất; trả bản hiện hành và có tạo mới không. */
export function recordDataVersion(buildDir: string, data: GameDataFiles, at: string): { n: number; created: boolean } {
  const versions = readVersions(buildDir);
  const hash = `sha256:${dataHash(data)}`;
  const last = versions[versions.length - 1];
  if (last?.dataHash === hash) return { n: last.n, created: false };
  const n = (last?.n ?? 0) + 1;
  mkdirSync(join(buildDir, 'data'), { recursive: true });
  writeFileSync(snapshotPath(buildDir, n), `${canonicalize(data)}\n`);
  const doc: Doc = { schema: 'data-versions/1', versions: [...versions, { n, dataHash: hash, at }] };
  writeFileSync(docPath(buildDir), `${JSON.stringify(doc, null, 2)}\n`);
  return { n, created: true };
}
