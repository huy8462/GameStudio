// T-0096 (CR-17; SRS-04 §6.1, FR-CLI-11): provenance của asset trong gói nhập: <tệp>.provenance.json hoặc bố cục engine
// assets/<loại>/<id>/v<n>/* + assets/provenance/<id>@<n>.json; registry.json, provenance/* không phải asset.
import { describe, expect, it } from 'vitest';

import { engineAssetOf, isAssetMeta, provenanceKeyOf } from './checks.js';

describe('provenance asset nhập', () => {
  const files = new Map<string, unknown>([
    ['assets/models/khoi/v2/lod0.glb', 1],
    ['assets/provenance/khoi@2.json', 1],
    ['assets/models/tru/v1/lod0.glb', 1],
    ['assets/da/1/da.glb', 1],
    ['assets/da/1/da.glb.provenance.json', 1],
    ['assets/registry.json', 1],
  ]);

  it('bố cục engine và SRS-04 §6.1 đều nhận; thiếu thì null', () => {
    expect(engineAssetOf('assets/models/khoi/v2/lod0.glb')).toEqual({ id: 'khoi', version: 2 });
    expect(engineAssetOf('assets/da/1/da.glb')).toBeNull();
    expect(provenanceKeyOf('assets/models/khoi/v2/lod0.glb', files)).toBe('assets/provenance/khoi@2.json');
    expect(provenanceKeyOf('assets/da/1/da.glb', files)).toBe('assets/da/1/da.glb.provenance.json');
    expect(provenanceKeyOf('assets/models/tru/v1/lod0.glb', files)).toBeNull();
  });

  it('tệp mô tả không phải asset', () => {
    expect([...files.keys()].filter((k) => !isAssetMeta(k))).toEqual([
      'assets/models/khoi/v2/lod0.glb',
      'assets/models/tru/v1/lod0.glb',
      'assets/da/1/da.glb',
    ]);
  });
});
