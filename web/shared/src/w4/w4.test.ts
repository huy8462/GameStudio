// T-0089, T-0094: credit tự sinh (FR-AST-30), thiếu provenance (FR-WEB-39), hết hạn link (AC-08-06), form môi trường
// (FR-WLD-36, 38), zip ghi/đọc lại.
import { describe, expect, it } from 'vitest';

import { checkEnvValue, ENV_FIELDS, envImpact, paletteFields } from '../editor/env-fields.js';
import {
  buildCredits,
  collectAssetRefs,
  linkActive,
  linkExpiry,
  missingProvenance,
  type CreditAsset,
} from './publish.js';

const A = (ref: string, kind: string, source: CreditAsset['source'], status = 'DaDuyet'): CreditAsset => ({
  ref,
  name: ref,
  kind,
  status,
  source,
});

describe('credit + provenance', () => {
  it('thu tham chiếu asset trong dữ liệu, không trùng, sắp xếp', () => {
    expect(
      collectAssetRefs({ 'a.json': { x: ['asset:b@2', { y: 'asset:a@1' }], z: 'asset:b@2', w: 'asset:Sai@1' } }),
    ).toEqual(['asset:a@1', 'asset:b@2']);
  });
  it('thiếu provenance: không có, chưa duyệt, thiếu license', () => {
    const list = [
      A('asset:a@1', 'model', { origin: 'x', license: 'CC0' }),
      A('asset:b@1', 'model', { origin: 'x' }),
      A('asset:c@1', 'model', { origin: 'x', license: 'CC0' }, 'ChoDuyet'),
    ];
    expect(missingProvenance(['asset:a@1', 'asset:b@1', 'asset:c@1', 'asset:d@1'], list)).toEqual([
      'asset:b@1',
      'asset:c@1',
      'asset:d@1',
    ]);
  });
  it('nhóm credit theo FR-AST-30; địa hình thật thêm OSM', () => {
    const c = buildCredits(
      [
        A('asset:nhac@1', 'music', { origin: 'elevenlabs', license: 'ElevenLabs ToS' }),
        A('asset:go@1', 'material', { origin: 'polyhaven', license: 'CC0', author: 'Poly Haven' }),
        A('asset:nha@1', 'model', { origin: 'kenney', license: 'CC0' }),
      ],
      { 'world.json': { source: 'real' } },
    );
    expect(Object.keys(c).sort()).toEqual(['ban_do', 'dich_vu_ai', 'mo_hinh', 'vat_lieu']);
    expect(c.vat_lieu?.[0]).toMatchObject({ name: 'asset:go@1', author: 'Poly Haven', license: 'CC0' });
  });
  it('AC-08-06: link 7 ngày hết hiệu lực sau 8 ngày; không hạn luôn còn; thu hồi hết', () => {
    const exp = linkExpiry(0, 7);
    expect(linkActive({ revokedAt: null, expiresAt: exp }, 8 * 86_400_000)).toBe(false);
    expect(linkActive({ revokedAt: null, expiresAt: linkExpiry(0, null) }, 1e13)).toBe(true);
    expect(linkActive({ revokedAt: 1, expiresAt: null }, 2)).toBe(false);
  });
});

describe('form môi trường', () => {
  it('mỗi trường có mặc định hợp lệ, min ≤ max, loại ảnh hưởng', () => {
    for (const f of ENV_FIELDS) {
      expect(checkEnvValue(f, f.default), f.pointer).toBeNull();
      if (f.min !== undefined && f.max !== undefined) expect(f.min).toBeLessThan(f.max);
      expect(f.effect === 'runtime' || f.effect.startsWith('build:')).toBe(true);
    }
  });
  it('kiểm giá trị ngoài giới hạn', () => {
    const wind = ENV_FIELDS.find((f) => f.pointer === '/weather/wind');
    expect(wind && checkEnvValue(wind, 2)).toBe('lớn nhất 1');
  });
  it('gộp ảnh hưởng: chỉ runtime → áp nóng; có build → danh sách bước', () => {
    const rt = ENV_FIELDS.filter((f) => f.effect === 'runtime');
    expect(envImpact(rt)).toEqual({ runtimeOnly: true, buildSteps: [] });
    const pal = paletteFields({ colors: [{ id: 'a', hex: '#112233' }] });
    expect(envImpact([...rt, ...pal, ...pal])).toEqual({ runtimeOnly: false, buildSteps: ['materials'] });
  });
});
