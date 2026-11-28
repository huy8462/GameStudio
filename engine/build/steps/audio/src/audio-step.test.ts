// T-0031 (TST: MOD-AST-13, PSC-AST-11, DTO-AST-05, ADR-037): lập việc (thuần) và bước audio với ffmpeg thật; tất định.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { validate } from '@gamestudio/schema';
import { afterAll, describe, expect, it } from 'vitest';

import { type AudioIndex, normalizeAmbience, planAudio, refId, run, StepDataError } from './index.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'gs-audio-step-'));
  dirs.push(d);
  return d;
};

describe('planAudio, normalizeAmbience (thuần)', () => {
  const amb = normalizeAmbience([{ zoneId: 'z1', todIds: ['toi', 'sang'], ref: 'assets/audio/gio.wav', volume: 0.6 }]);

  it('ref quy về id; todIds sắp; volume mặc định 1', () => {
    expect(amb).toEqual([{ zoneId: 'z1', todIds: ['sang', 'toi'], ref: 'gio', volume: 0.6 }]);
    expect(refId('audio/gio.audio.json')).toBe('gio');
    expect(normalizeAmbience([{ regionId: 'r', ref: 'x' }])).toEqual([
      { regionId: 'r', todIds: [], ref: 'x', volume: 1 },
    ]);
    expect(normalizeAmbience(undefined)).toEqual([]);
  });

  it('ambience sai dạng → StepDataError', () => {
    expect(() => normalizeAmbience([{ ref: 'x' }])).toThrow(StepDataError);
    expect(() => normalizeAmbience([{ zoneId: 'a', regionId: 'b', ref: 'x' }])).toThrow(/đúng một/);
    expect(() => normalizeAmbience([{ zoneId: 'a', ref: 'x', volume: 2 }])).toThrow(/volume/);
    expect(() => normalizeAmbience({})).toThrow(/mảng/);
  });

  it('mặc định theo ambience; <id>.json ghi đè; bỏ tệp không phải nguồn', () => {
    const files = ['assets/audio/gio.wav', 'assets/audio/buoc.mp3', 'assets/audio/buoc.json', 'assets/audio/x.txt'];
    const jobs = planAudio(files, { buoc: { kind: 'sfx', tags: ['chan', 'chan'], surface: 'co' } }, amb);
    expect(jobs).toEqual([
      { id: 'buoc', source: 'assets/audio/buoc.mp3', kind: 'sfx', loop: false, tags: ['chan'], surface: 'co' },
      { id: 'gio', source: 'assets/audio/gio.wav', kind: 'ambience', loop: true, tags: [] },
    ]);
    const lp = planAudio(['assets/audio/gio.wav'], { gio: { loopPoints: { startS: 0.5, endS: 2 } } }, amb);
    expect(lp[0]?.loopRange).toEqual({ startS: 0.5, endS: 2 });
  });

  it('trùng id, tên sai, ambience trỏ id không có, cấu hình sai → StepDataError', () => {
    expect(() => planAudio(['assets/audio/a.wav', 'assets/audio/a.mp3'], {}, [])).toThrow(/trùng/);
    expect(() => planAudio(['assets/audio/Gio To.wav'], {}, [])).toThrow(/không hợp lệ/);
    expect(() => planAudio([], {}, amb)).toThrow(/không có assets\/audio\/gio/);
    expect(() => planAudio(['assets/audio/a.wav'], { a: { kind: 'nhac' } }, [])).toThrow(/kind/);
    expect(() => planAudio(['assets/audio/a.wav'], { a: { loopPoints: { startS: 2, endS: 1 } } }, [])).toThrow(
      /loopPoints/,
    );
  });
});

const hasFfmpeg = spawnSync('ffmpeg', ['-hide_banner', '-version'], { windowsHide: true }).status === 0;

/** Game thử: assets/audio/gio.wav (nhiễu nâu lọc thấp 3 s, tất định nhờ seed). */
function game(withAudio: boolean): string {
  const d = tmp();
  if (!withAudio) return d;
  mkdirSync(join(d, 'assets/audio'), { recursive: true });
  const r = spawnSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-nostdin',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'anoisesrc=d=3:c=brown:r=48000:a=0.2:s=31,lowpass=f=1200',
      '-fflags',
      '+bitexact',
      '-flags:a',
      '+bitexact',
      join(d, 'assets/audio/gio.wav'),
    ],
    { windowsHide: true },
  );
  expect(r.status).toBe(0);
  return d;
}

const ctx = (gameDir: string, files: string[], ambience: unknown[] = []) => ({
  gameDir,
  inputs: { data: { '/world.json/ambience': ambience }, files, params: {} },
  outDir: tmp(),
});

describe('run()', () => {
  it('không có tệp âm thanh → chỉ mục rỗng, đạt', async () => {
    const c = ctx(game(false), []);
    const r = await run(c);
    expect(r.result).toBe('pass');
    expect(JSON.parse(readFileSync(join(c.outDir, 'audio.json'), 'utf8'))).toEqual({
      schema: 'audio-index/1',
      clips: [],
      ambience: [],
    });
  });

  it('JSON cấu hình hỏng → StepDataError', async () => {
    const g = game(false);
    mkdirSync(join(g, 'assets/audio'), { recursive: true });
    writeFileSync(join(g, 'assets/audio/a.json'), '{');
    await expect(run(ctx(g, ['assets/audio/a.json']))).rejects.toThrow(StepDataError);
  });

  it.skipIf(!hasFfmpeg)(
    'gio.wav + ambience → m4a, sidecar audio/1 có loopPoints, chỉ mục; hai lần cùng byte',
    { timeout: 120_000 },
    async () => {
      const g = game(true);
      const amb = [{ zoneId: 'z1', todIds: [], ref: 'gio', volume: 0.6 }];
      const a = ctx(g, ['assets/audio/gio.wav'], amb);
      const b = ctx(g, ['assets/audio/gio.wav'], amb);
      const r = await run(a);
      await run(b);
      expect(r.result, JSON.stringify(r.checks)).toBe('pass');
      expect(r.metrics).toMatchObject({ clips: 1, ambience: 1 });
      const idx = JSON.parse(readFileSync(join(a.outDir, 'audio.json'), 'utf8')) as AudioIndex;
      expect(idx.clips[0]).toMatchObject({
        id: 'gio',
        kind: 'ambience',
        loop: true,
        file: 'audio/gio.m4a',
        sidecar: 'audio/gio.audio.json',
      });
      const lp = idx.clips[0]?.loopPoints;
      expect(lp?.startS).toBeCloseTo(0.1, 2);
      expect((lp?.endS ?? 0) - (lp?.startS ?? 0)).toBeGreaterThan(2.8);
      expect(idx.ambience).toEqual([{ zoneId: 'z1', todIds: [], ref: 'gio', volume: 0.6 }]);
      const side = JSON.parse(readFileSync(join(a.outDir, 'audio/gio.audio.json'), 'utf8')) as unknown;
      expect(validate('audio', side)).toEqual([]);
      for (const f of ['audio.json', 'audio/gio.m4a', 'audio/gio.audio.json'])
        expect(readFileSync(join(a.outDir, f)).equals(readFileSync(join(b.outDir, f))), f).toBe(true);
    },
  );
});
