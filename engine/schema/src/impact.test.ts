// T-0032: impact (PSC-GEN-03, TC-GEN-06, AC-01-05) và diffPointers.
import { describe, expect, it } from 'vitest';

import { diffPointers, downstreamClosure, impact, type ImpactStep, normalizePointer } from './impact.js';

const STEPS: ImpactStep[] = [
  { id: 'world.heightfield', deps: [], perZone: false, dataPointers: ['/world.json/procedural'] },
  { id: 'terrain.mesh', deps: ['world.heightfield'], perZone: true, dataPointers: ['/world.json/zones/[id={zone}]'] },
  { id: 'navmesh', deps: ['terrain.mesh'], perZone: true, dataPointers: [] },
  // lighting.bake (E5) chưa có step.json thật: khai ở đây theo SRS-04 §6.2 để kiểm AC-01-05.
  { id: 'lighting.bake', deps: ['terrain.mesh'], perZone: true, dataPointers: ['/world.json/timeOfDay'] },
  { id: 'packager', deps: ['navmesh', 'lighting.bake'], perZone: false, dataPointers: ['/game.json'] },
];
const ctx = {
  steps: STEPS,
  allZones: ['z1', 'z2'],
  zonesOf: (p: string) => {
    const m = /^\/world\.json\/zones\/(\d+)/.exec(p);
    return m ? [['z1', 'z2'][Number(m[1])] ?? 'z1'] : undefined;
  },
};

describe('impact (PSC-GEN-03)', () => {
  it('AC-01-05: đổi thời điểm → lighting.bake + packager, mọi zone, ước lượng theo DEFAULT_MIN', () => {
    const r = impact(['/world.json/timeOfDay/1/hour'], ctx);
    expect(r).toMatchObject({
      runtimeOnly: false,
      buildSteps: ['lighting.bake', 'packager'],
      zones: ['z1', 'z2'],
      pointersBuild: ['/world.json/timeOfDay/1/hour'],
    });
    expect(r.estimateMinutes).toBe(90 * 2 + 3);
  });

  it('đổi zone z2 → chuỗi theo deps đảo, chỉ z2', () => {
    const r = impact(['/world.json/zones/1/polygon'], ctx);
    expect(r.buildSteps).toEqual(['terrain.mesh', 'lighting.bake', 'navmesh', 'packager']);
    expect(r.zones).toEqual(['z2']);
  });

  it('chỉ runtime → không bước nào; không rõ → packager', () => {
    expect(impact(['/world.json/postFx/bloom', '/entities~1npc~1ba-lan.json/name'], ctx)).toMatchObject({
      runtimeOnly: true,
      buildSteps: [],
      pointersRuntime: ['/entities~1npc~1ba-lan.json/name', '/world.json/postFx/bloom'],
    });
    expect(impact(['/khac.json/x'], ctx).buildSteps).toEqual(['packager']);
  });

  it('downstreamClosure, normalizePointer', () => {
    expect(downstreamClosure(STEPS, new Set(['world.heightfield']))).toEqual([
      'world.heightfield',
      'terrain.mesh',
      'lighting.bake',
      'navmesh',
      'packager',
    ]);
    expect(normalizePointer('/world.json/zones/[id={zone}]')).toBe('/world.json/zones');
  });
});

describe('diffPointers', () => {
  it('đi theo khoá và chỉ số, mảng đổi độ dài → cả mảng, tệp thêm/bớt', () => {
    const a = { 'world.json': { timeOfDay: [{ hour: 7 }, { hour: 12 }], seed: 1 }, 'game.json': { id: 'g' } };
    const b = {
      'world.json': { timeOfDay: [{ hour: 7 }, { hour: 13 }], seed: 1, zones: [] },
      'npc/a.json': { name: 'x' },
    };
    expect(diffPointers(a, b)).toEqual([
      '/game.json',
      '/npc~1a.json',
      '/world.json/timeOfDay/1/hour',
      '/world.json/zones',
    ]);
    expect(diffPointers(a, a)).toEqual([]);
  });
});
