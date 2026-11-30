// T-0046: thư viện 6 họ khung xương (FR-CHR-41): 12 loài mẫu (≥ 2 loài mỗi họ, FR-CHR-25) sinh bằng Blender, mỗi loài có
// khung xương chuẩn của họ, bộ clip tối thiểu SRS-05 §2.2, provenance generator; tham số sai → ERR-CLI-01.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkAssets } from '@gamestudio/asset-import';
import { validate } from '@gamestudio/schema';
import { afterAll, describe, expect, it } from 'vitest';

import { runRecipe, type Recipe } from './run-recipe.js';

const RECIPES = join(dirname(fileURLToPath(import.meta.url)), '../recipes/sinh-vat');
const blender = process.env['GS_BLENDER'] ?? 'blender';
const hasBlender = spawnSync(blender, ['--version'], { encoding: 'utf8' }).status === 0;
const dir = mkdtempSync(join(tmpdir(), 'gs-creature-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const MIN_CLIPS: Record<string, string[]> = {
  nguoi: ['idle', 'walk', 'run', 'turn', 'bend', 'sit', 'wave', 'talk', 'work'],
  thu4_nho: ['idle', 'walk', 'run', 'lie', 'sit', 'sniff', 'eat'],
  thu4_lon: ['idle', 'walk_slow', 'graze', 'lie', 'tail'],
  gia_cam: ['idle', 'walk', 'peck', 'flap', 'run'],
  chim: ['fly', 'glide', 'land', 'perch', 'takeoff'],
  ca: ['swim', 'flick', 'surface'],
};

describe.skipIf(!hasBlender)('sinh vật 6 họ (Blender thật)', { timeout: 600_000 }, () => {
  it('12 loài mẫu: ≥ 2 loài mỗi họ, đủ clip tối thiểu, trong trần tam giác, provenance hợp lệ', async () => {
    const o = { assetsDir: join(dir, 'assets'), by: 'claude', nowIso: '2026-11-30T00:00:00.000Z' };
    const perFamily: Record<string, number> = {};
    for (const f of readdirSync(RECIPES).sort()) {
      const r = JSON.parse(readFileSync(join(RECIPES, f), 'utf8')) as Recipe;
      const res = await runRecipe(r, o);
      expect(res.ok, `${f}: ${JSON.stringify(res)}`).toBe(true);
      if (!res.ok) continue;
      const a = res.assets[0];
      expect(validate('asset', a)).toEqual([]);
      const fam = a?.animation?.family ?? '';
      perFamily[fam] = (perFamily[fam] ?? 0) + 1;
      expect(Object.keys(a?.animation?.clips ?? {})).toEqual(expect.arrayContaining(MIN_CLIPS[fam] ?? ['?']));
      expect(a?.budgetCheck.result).not.toBe('fail');
    }
    expect(Object.keys(perFamily).sort()).toEqual(Object.keys(MIN_CLIPS).sort());
    for (const n of Object.values(perFamily)) expect(n).toBeGreaterThanOrEqual(2);
    expect(checkAssets(join(dir, 'assets')).result).toBe('pass');
    const bad = await runRecipe(
      { id: 'xx-a', family: 'sinh-vat', generatorVersion: '^1', seed: 1, params: { family: 'rong', heightM: 1 } },
      o,
    );
    expect(bad).toMatchObject({ ok: false, code: 'ERR-CLI-01' });
  });
});
