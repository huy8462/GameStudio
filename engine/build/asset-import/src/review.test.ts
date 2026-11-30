// T-0044: duyệt asset (AC-03-06 tượng rủi ro cao cần 2 vòng duyệt, có turntable và thông số; FR-AST-35 duyệt lô;
// PSC-AST-14: từ chối cần lý do, chưa turntable không gửi duyệt được).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { budgetCheck, readRegistry, writeRegistry, type AssetRecord } from './registry.js';
import { review, reviewBatch, submit } from './review.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function rec(id: string, o: Partial<AssetRecord> = {}): AssetRecord {
  const stats = { lod0Tris: 2000, materials: 2, maxTexture: 1024, sizeMB: 0.2 };
  return {
    schema: 'asset/1',
    id,
    version: 1,
    kind: 'model',
    name: id,
    tags: [],
    source: 'generator',
    license: 'own',
    status: 'Nhap',
    highRisk: false,
    files: { lod0: 'x.glb', turntable: ['0.png', '90.png', '180.png', '270.png'] },
    stats,
    budgetCheck: budgetCheck(stats, 8000),
    provenanceRef: 'p.json',
    createdBy: 'claude',
    createdAt: '2026-11-30',
    ...o,
  };
}

const at = '2026-11-30T01:00:00Z';

describe('duyệt asset', () => {
  it('AC-03-06: tượng highRisk → approve vòng 1 vẫn ChoDuyet, vòng 2 → DaDuyet; có turntable + thông số', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gs-review-'));
    dirs.push(dir);
    writeRegistry(dir, [rec('tuong-phat-a', { highRisk: true }), rec('ghe-go-a', { files: { lod0: 'y.glb' } })]);
    expect(submit(dir, 'ghe-go-a')).toMatchObject({ ok: false, message: 'chưa có turntable 4 góc' });
    expect(submit(dir, 'tuong-phat-a').ok).toBe(true);
    expect(review(dir, 'tuong-phat-a', { decision: 'reject', by: 'Huy', at })).toMatchObject({ ok: false });
    const r1 = review(dir, 'tuong-phat-a', { decision: 'approve', by: 'Huy', at });
    expect(r1.ok && r1.records[0]?.status).toBe('ChoDuyet');
    const r2 = review(dir, 'tuong-phat-a', { decision: 'approve', by: 'Huy', at });
    expect(r2.ok && r2.records[0]?.status).toBe('DaDuyet');
    const t = readRegistry(dir).find((a) => a.id === 'tuong-phat-a');
    expect(t?.reviews?.map((x) => x.round)).toEqual([1, 2]);
    expect(t?.stats.lod0Tris).toBe(2000);
  });

  it('FR-AST-35: lô biến thể cùng recipe duyệt một lần sau khi có bản đã duyệt; highRisk bỏ khỏi lô', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gs-review-'));
    dirs.push(dir);
    const r = 'recipes/nha-a.json';
    writeRegistry(dir, [
      rec('nha-a-1', { recipeRef: r, status: 'ChoDuyet' }),
      rec('nha-a-2', { recipeRef: r, status: 'ChoDuyet' }),
      rec('nha-a-3', { recipeRef: r, status: 'ChoDuyet', highRisk: true }),
    ]);
    expect(reviewBatch(dir, r, { decision: 'approve', by: 'Huy', at })).toMatchObject({ ok: false });
    expect(review(dir, 'nha-a-1', { decision: 'approve', by: 'Huy', at }).ok).toBe(true);
    const b = reviewBatch(dir, r, { decision: 'approve', by: 'Huy', at });
    expect(b.ok && b.records.map((a) => a.id)).toEqual(['nha-a-2']);
    expect(readRegistry(dir).map((a) => a.status)).toEqual(['DaDuyet', 'DaDuyet', 'ChoDuyet']);
  });
});
