// T-0041: nhập asset CC0 (AC-03-01 chum CC0 → scale/pivot đúng, 3 LOD, provenance URL + license; AC-03-02 CC-BY-NC →
// từ chối có lý do; TC-AST-01, 02), ΔE2000 (cặp kiểm của Sharma 2005), chuẩn hoá license.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Document } from '@gltf-transform/core';
import { getBounds } from '@gltf-transform/functions';
import { validate } from '@gamestudio/schema';
import { afterEach, describe, expect, it } from 'vitest';

import { checkAssets } from './check.js';
import { deltaE2000 } from './color.js';
import { getIO } from './geometry.js';
import { normalizeLicense } from './license.js';
import { importAsset } from './pipeline.js';
import { readRegistry } from './registry.js';

const CONFIG = join(dirname(fileURLToPath(import.meta.url)), '../config');
const dirs: string[] = [];
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'gs-asset-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Chum thô: mặt tròn xoay 96 × 48 (≈ 9.2k tam giác) đặt lệch gốc, đơn vị "cm" (cao 60), màu đỏ. */
async function chumGlb(dir: string): Promise<string> {
  const doc = new Document();
  const buf = doc.createBuffer();
  const seg = 96;
  const rings = 48;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r <= rings; r++) {
    const v = r / rings;
    const radius = 20 + 12 * Math.sin(v * Math.PI) - (v > 0.85 ? (v - 0.85) * 60 : 0);
    for (let s = 0; s < seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      pos.push(100 + radius * Math.cos(a), 30 + v * 60, -50 + radius * Math.sin(a));
    }
  }
  for (let r = 0; r < rings; r++)
    for (let s = 0; s < seg; s++) {
      const a = r * seg + s;
      const b = r * seg + ((s + 1) % seg);
      idx.push(a, a + seg, b, b, a + seg, b + seg);
    }
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf))
    .setMaterial(doc.createMaterial('dat-nung').setBaseColorFactor([0.8, 0.1, 0.1, 1]));
  const node = doc.createNode('chum').setMesh(doc.createMesh('chum').addPrimitive(prim));
  doc.createScene('s').addChild(node);
  const file = join(dir, 'chum.glb');
  writeFileSync(file, await (await getIO()).writeBinary(doc));
  return file;
}

const source = (dir: string, license: string): void =>
  writeFileSync(
    join(dir, 'chum.glb.source.json'),
    JSON.stringify({
      url: 'https://polyhaven.com/a/clay_jar',
      author: 'Tác giả A',
      title: 'Chum đất',
      license,
      retrievedAt: '2026-11-30',
    }),
  );

const opts = (dir: string, file: string) => ({
  file,
  assetsDir: join(dir, 'assets'),
  configDir: CONFIG,
  capKind: 'prop-nho',
  realSize: [0.6, 0.6, 0.6] as [number, number, number],
  palette: [{ id: 'vl-dat', hex: '#8a5a3c', role: 'vat_lieu' }],
  by: 'claude',
  nowIso: '2026-11-30T00:00:00.000Z',
});

describe('asset import', { timeout: 60_000 }, () => {
  it('AC-03-01: chum CC0 → pivot giữa đáy, cao 0,6 m, 3 LOD 100/40/15 %, provenance URL + license, bản ghi Nhap', async () => {
    const dir = tmp();
    const file = await chumGlb(dir);
    source(dir, 'CC0 1.0 Universal');
    const r = await importAsset({ ...opts(dir, file), name: 'mo-hinh-chum-a' });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    const rec = r.record;
    expect(rec).toMatchObject({ id: 'mo-hinh-chum-a', version: 1, source: 'cc0', license: 'CC0-1.0', status: 'Nhap' });
    expect(rec.stats.lod0Tris).toBeLessThanOrEqual(3000 * 1.05); // trần prop nhỏ
    expect(rec.stats.lod1Tris).toBeLessThanOrEqual(Math.ceil(rec.stats.lod0Tris * 0.45));
    expect(rec.stats.lod2Tris).toBeLessThanOrEqual(Math.ceil(rec.stats.lod0Tris * 0.2));
    expect(validate('asset', rec)).toEqual([]);
    const prov = JSON.parse(readFileSync(join(dir, 'assets', rec.provenanceRef), 'utf8')) as Record<string, unknown>;
    expect(validate('provenance', prov)).toEqual([]);
    expect(prov).toMatchObject({
      url: 'https://polyhaven.com/a/clay_jar',
      license: 'CC0-1.0',
      sourceName: 'Poly Haven',
    });
    const lod0 = await (await getIO()).read(join(dir, 'assets', rec.files.lod0));
    const b = getBounds(lod0.getRoot().listScenes()[0] as never);
    expect(b.min[1]).toBeCloseTo(0, 3);
    expect((b.min[0] + b.max[0]) / 2).toBeCloseTo(0, 2);
    expect((b.min[2] + b.max[2]) / 2).toBeCloseTo(0, 2);
    expect(Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2])).toBeCloseTo(0.6, 2);
    expect(r.sync.shifted[0]?.target).toBe('vl-dat');
    expect(readRegistry(join(dir, 'assets'))).toHaveLength(1);
    // Nhập lại cùng tên → phiên bản 2, giữ phiên bản 1.
    const r2 = await importAsset({ ...opts(dir, file), name: 'mo-hinh-chum-a' });
    expect(r2.ok && r2.record.version).toBe(2);
    // AC-03-04: bỏ provenance của một asset → kiểm Fail chỉ rõ asset đó.
    expect(checkAssets(join(dir, 'assets')).result).toBe('pass');
    rmSync(join(dir, 'assets', rec.provenanceRef));
    const c = checkAssets(join(dir, 'assets'));
    expect(c.result).toBe('fail');
    expect(c.checks.filter((x) => x.result === 'fail')).toEqual([
      { id: 'mo-hinh-chum-a@1', result: 'fail', message: 'thiếu tệp provenance' },
    ]);
  });

  it('AC-03-02: CC-BY-NC → từ chối ERR-AST-02, không ghi gì; miền ngoài danh sách → ERR-AST-01', async () => {
    const dir = tmp();
    const file = await chumGlb(dir);
    source(dir, 'CC BY-NC 4.0');
    const r = await importAsset(opts(dir, file));
    expect(r).toMatchObject({ ok: false, code: 'ERR-AST-02' });
    expect(readRegistry(join(dir, 'assets'))).toHaveLength(0);
    writeFileSync(
      join(dir, 'chum.glb.source.json'),
      JSON.stringify({
        url: 'https://example.com/x',
        author: 'B',
        title: 'X',
        license: 'CC0',
        retrievedAt: '2026-11-30',
      }),
    );
    expect(await importAsset(opts(dir, file))).toMatchObject({ ok: false, code: 'ERR-AST-01' });
  });
});

describe('màu, license', () => {
  it('ΔE2000 khớp cặp kiểm Sharma 2005', () => {
    expect(deltaE2000([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 3);
    expect(deltaE2000([50, -1.1848, -84.8006], [50, 0, -82.7485])).toBeCloseTo(1.0, 3);
    expect(deltaE2000([60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387])).toBeCloseTo(1.2644, 3);
  });

  it('chuẩn hoá license', () => {
    expect(normalizeLicense('CC0')).toBe('CC0-1.0');
    expect(normalizeLicense('Creative Commons Zero')).toBe('CC0-1.0');
    expect(normalizeLicense('CC0 1.0 Universal (CC0 1.0) Public Domain Dedication')).toBe('CC0-1.0');
    expect(normalizeLicense('CC BY 4.0')).toBe('CC BY 4.0');
  });
});
