// T-0042, T-0043: generator theo họ (AC-03-03 "nhà một gian" 10 seed → 10 biến thể, không sửa mã, mỗi cái có provenance;
// TC-AST-03), 12 primitive (FR-AST-07), tất định (NFR-AST-03), tham số sai → ERR-CLI-01, collider đơn giản.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkAssets, readRegistry } from '@gamestudio/asset-import';
import { Pcg32 } from '@gamestudio/rng';
import { validate } from '@gamestudio/schema';
import { afterEach, describe, expect, it } from 'vitest';

import { autoCollider } from './gltf.js';
import { MeshBuilder, triCount } from './mesh.js';
import { PRIMITIVES, withDefaults } from './primitives.js';
import { runRecipe, semverOk, type Recipe } from './run-recipe.js';
import './kit-builder.js';
import './organic.js';

const dirs: string[] = [];
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'gs-forge-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const opts = (dir: string) => ({ assetsDir: join(dir, 'assets'), by: 'claude', nowIso: '2026-11-30T00:00:00.000Z' });

const NHA: Recipe = {
  id: 'nha-mot-gian-a',
  family: 'nha',
  generatorVersion: '^1',
  seed: 7,
  params: { gian: 1, tang: 1, mai: 'hai-mai', cua: 1 },
  variants: { count: 10, safeRanges: { khauDo: [2.8, 3.8], sau: [3.5, 5.5], caoTang: [2.4, 3.2], doc: [0.3, 0.7] } },
  tags: ['nha'],
};

describe('asset forge', { timeout: 120_000 }, () => {
  it('AC-03-03: nhà một gian, 10 seed → 10 biến thể khác nhau, mỗi cái provenance hợp lệ, trong trần nhà 15k', async () => {
    const dir = tmp();
    const r = await runRecipe(NHA, opts(dir), 10);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    expect(r.assets.map((a) => a.id)).toEqual(Array.from({ length: 10 }, (_, i) => `nha-mot-gian-a-${i + 1}`));
    const glbs = new Set(r.assets.map((a) => readFileSync(join(dir, 'assets', a.files.lod0)).toString('base64')));
    expect(glbs.size).toBe(10);
    for (const a of r.assets) {
      expect(validate('asset', a)).toEqual([]);
      expect(a.stats.lod0Tris).toBeLessThanOrEqual(15000);
      const prov = JSON.parse(readFileSync(join(dir, 'assets', a.provenanceRef), 'utf8')) as Record<string, unknown>;
      expect(validate('provenance', prov)).toEqual([]);
      expect(prov).toMatchObject({ type: 'generator', family: 'nha', generatorVersion: '1.0.0' });
    }
    expect(checkAssets(join(dir, 'assets')).result).toBe('pass');
    expect(readRegistry(join(dir, 'assets'))).toHaveLength(10);
  });

  it('tất định: cùng recipe → cùng glb; tham số sai → ERR-CLI-01; generator khác major → lỗi', async () => {
    const a = tmp();
    const b = tmp();
    const one: Recipe = {
      ...NHA,
      id: 'nha-ba-gian-a',
      params: { gian: 3, mai: 'bon-mai', cua: 3, hien: 1.2 },
      variants: undefined as never,
    };
    const ra = await runRecipe(one, opts(a));
    const rb = await runRecipe(one, opts(b));
    expect(ra.ok && rb.ok).toBe(true);
    const f = 'assets/models/nha-ba-gian-a/v1/lod0.glb';
    expect(readFileSync(join(a, f)).equals(readFileSync(join(b, f)))).toBe(true);
    expect(await runRecipe({ ...one, params: { gian: 9 } }, opts(tmp()))).toMatchObject({
      ok: false,
      code: 'ERR-CLI-01',
    });
    expect(await runRecipe({ ...one, generatorVersion: '^2' }, opts(tmp()))).toMatchObject({ ok: false });
    expect(semverOk('1.0.0', '^1')).toBe(true);
    expect(semverOk('1.2.0', '1.1')).toBe(false);
  });

  it('FR-AST-07: 12 primitive dựng được với mặc định; primitive qua họ `primitive`', async () => {
    expect(Object.keys(PRIMITIVES).sort()).toEqual(
      ['ban', 'bac', 'chum', 'cot', 'cua', 'daTang', 'dam', 'ghe', 'hangRao', 'mai', 'thung', 'tuong'].sort(),
    );
    for (const [k, d] of Object.entries(PRIMITIVES)) {
      const mb = new MeshBuilder();
      d.build(mb, withDefaults(d, {}), new Pcg32(1));
      expect(triCount(mb), k).toBeGreaterThan(0);
    }
    const r = await runRecipe(
      { id: 'prop-chum-a', family: 'primitive', generatorVersion: '^1', seed: 1, params: { type: 'chum', cao: 0.7 } },
      opts(tmp()),
    );
    expect(r.ok && r.assets[0]?.stats.lod0Tris).toBeGreaterThan(100);
    expect(
      await runRecipe(
        { id: 'prop-chum-b', family: 'primitive', generatorVersion: '^1', seed: 1, params: { type: 'chum', cao: 9 } },
        opts(tmp()),
      ),
    ).toMatchObject({ ok: false, code: 'ERR-CLI-01' });
  });

  it('FR-AST-09: đá tảng và gốc cây hữu cơ theo seed (khác seed → khác hình), trong trần prop nhỏ', async () => {
    const dir = tmp();
    const da = await runRecipe(
      {
        id: 'da-tang-a',
        family: 'da',
        generatorVersion: '^1',
        seed: 3,
        params: { rong: 1.4 },
        variants: { count: 3, safeRanges: { gogh: [0.1, 0.35] } },
      },
      opts(dir),
      3,
    );
    expect(da.ok).toBe(true);
    if (!da.ok) return;
    const g = new Set(da.assets.map((a) => readFileSync(join(dir, 'assets', a.files.lod0)).toString('base64')));
    expect(g.size).toBe(3);
    for (const a of da.assets) expect(a.stats.lod0Tris).toBeLessThanOrEqual(3000);
    const goc = await runRecipe(
      { id: 'goc-cay-a', family: 'goc-cay', generatorVersion: '^1', seed: 5, params: {} },
      opts(dir),
    );
    expect(goc.ok && goc.assets[0]?.stats.lod0Tris).toBeGreaterThan(50);
  });

  it('collider: hộp cho khối; viên nang cho vật thuôn (cột)', () => {
    const box = new MeshBuilder();
    PRIMITIVES['thung']?.build(box, withDefaults(PRIMITIVES['thung'] as never, {}), new Pcg32(1));
    expect(autoCollider(box).shape).toBe('box');
    const col = new MeshBuilder();
    PRIMITIVES['cot']?.build(col, withDefaults(PRIMITIVES['cot'] as never, {}), new Pcg32(1));
    expect(autoCollider(col)).toMatchObject({ shape: 'capsule', axis: 'y' });
  });
});
