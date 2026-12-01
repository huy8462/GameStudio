// T-0031 (PSC-CLI-02 bước 1, 7; PSC-AST-11 ambience): đóng gói âm thanh từ audio.json; core/full theo zone; manifest.audio.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { ambienceZone, packAudio } from './audio.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'gs-pack-audio-'));
  dirs.push(d);
  return d;
};

const sq = (x0: number, x1: number): [number, number][] => [
  [x0, -100],
  [x1, -100],
  [x1, 100],
  [x0, 100],
];
const world = {
  zones: [
    { id: 'z1', polygon: sq(-100, 0) },
    { id: 'z2', polygon: sq(0, 100) },
  ],
  regions: [{ id: 'rung', kind: 'forest', polygon: sq(40, 60) }],
};

/** Đầu ra giả của bước audio: ba clip, âm nền cho z1 (zoneId), z2 (regionId) và một mục trỏ vùng không có. */
function audioDir(): string {
  const d = tmp();
  mkdirSync(join(d, 'audio'));
  const clip = (id: string, loop: boolean) => {
    writeFileSync(join(d, `audio/${id}.m4a`), Buffer.from(`m4a-${id}`));
    writeFileSync(join(d, `audio/${id}.audio.json`), JSON.stringify({ schema: 'audio/1', id }));
    return {
      id,
      kind: loop ? 'ambience' : 'sfx',
      loop,
      ...(loop ? { loopPoints: { startS: 0.1, endS: 3.05 } } : {}),
      durationS: 3.25,
      file: `audio/${id}.m4a`,
      sidecar: `audio/${id}.audio.json`,
    };
  };
  const index = {
    schema: 'audio-index/1',
    clips: [clip('gio', true), clip('chim', true), clip('buoc', false)],
    ambience: [
      { regionId: 'rung', todIds: ['sang'], ref: 'chim', volume: 0.5 },
      { zoneId: 'z1', todIds: [], ref: 'gio', volume: 0.6 },
      { regionId: 'khong-co', todIds: [], ref: 'gio', volume: 1 },
    ],
  };
  writeFileSync(join(d, 'audio.json'), JSON.stringify(index));
  return d;
}

describe('packAudio', () => {
  it('zone theo zoneId hoặc trọng tâm region; region không có → undefined', () => {
    expect(ambienceZone({ zoneId: 'z2' }, world)).toBe('z2');
    expect(ambienceZone({ zoneId: 'z9' }, world)).toBeUndefined();
    expect(ambienceZone({ regionId: 'rung' }, world)).toBe('z2');
    expect(ambienceZone({ regionId: 'x' }, world)).toBeUndefined();
  });

  it('âm nền zone xuất phát vào core; zone khác vào full của zone đó; clip lẻ vào full zone xuất phát', () => {
    const src = audioDir();
    const out = tmp();
    const r = packAudio(src, out, world, 'z1');
    expect(r.clips).toBe(3);
    expect(r.byZone.get('z1')?.core.map((f) => f.path)).toEqual(['audio/gio.m4a', 'audio/gio.audio.json']);
    expect(r.byZone.get('z1')?.full.map((f) => f.path)).toEqual(['audio/buoc.m4a', 'audio/buoc.audio.json']);
    expect(r.byZone.get('z2')?.full.map((f) => f.path)).toEqual(['audio/chim.m4a', 'audio/chim.audio.json']);
    expect(r.ambience.map((a) => [a.zone, a.ref, a.volume])).toEqual([
      ['z1', 'gio', 0.6],
      ['z2', 'chim', 0.5],
    ]);
    expect(r.ambience[0]).toMatchObject({ loop: true, loopPoints: { startS: 0.1, endS: 3.05 }, durationS: 3.25 });
    expect(r.ambience[0]?.file).toMatchObject({ path: 'audio/gio.m4a', bytes: 7 });
    expect(r.warnings).toEqual([expect.stringMatching(/khong-co/)]);
    expect(readFileSync(join(out, 'audio/gio.m4a'), 'utf8')).toBe('m4a-gio');
    expect(packAudio(src, tmp(), world, 'z1')).toEqual(r);
  });

  it('không có bước audio hoặc audio.json → rỗng', () => {
    expect(packAudio(undefined, tmp(), world, 'z1')).toEqual({
      ambience: [],
      byZone: new Map(),
      warnings: [],
      sfx: {},
      clips: 0,
    });
    expect(packAudio(tmp(), tmp(), world, 'z1').clips).toBe(0);
  });
});
