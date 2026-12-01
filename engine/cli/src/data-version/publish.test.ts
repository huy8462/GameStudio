// T-0032: phiên bản dữ liệu, engine impact (FR-INT-19, AC-01-05 phần đồ thị thật), engine publish lần hai
// (FR-CLI-12, AC-CR01-06, TC-CLI-09). Build thật game mẫu nhỏ (vật liệu 64 px) nên chạy lâu (~2 phút).
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { runBuildCommand } from '../build-cmd/run.js';
import { EXIT } from '../exit-codes.js';
import { fakeClock } from '../orchestrator/test-fixtures.js';
import { runImpact } from './run-impact.js';
import { runPublish } from './run-publish.js';
import { readVersions } from './versions.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const STEPS = join(ROOT, 'engine/build/steps');
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function game(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gs-publish-'));
  dirs.push(dir);
  cpSync(join(ROOT, 'games/_template/data'), join(dir, 'data'), { recursive: true });
  patch(dir, 'game.json', (g) => ({ ...g, id: 'thu-xuat-ban' }));
  mkdirSync(join(dir, 'assets/materials'), { recursive: true });
  writeFileSync(
    join(dir, 'assets/materials/_settings.json'),
    JSON.stringify({ size: 64, hdri: { equirectWidth: 128, face: 16, mips: 3, samples: 8, skyFace: 16 } }),
  );
  // T-0050: nướng lightmap thử nhanh (atlas 64², 4 mẫu, lưới 16 m; bước lighting.bake đọc _settings.json).
  mkdirSync(join(dir, 'assets/lighting'), { recursive: true });
  writeFileSync(
    join(dir, 'assets/lighting/_settings.json'),
    JSON.stringify({ atlasPx: 64, samples: 4, gridStepM: 16 }),
  );
  mkdirSync(join(dir, 'brief/v1'), { recursive: true });
  writeFileSync(join(dir, 'brief/v1/hash.txt'), `sha256:${'d'.repeat(64)}\n`);
  return dir;
}

function patch(dir: string, file: string, f: (doc: Record<string, unknown>) => Record<string, unknown>): void {
  const p = join(dir, 'data', file);
  writeFileSync(p, JSON.stringify(f(JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>)));
}

const build = (dir: string) =>
  runBuildCommand({
    gameDir: dir,
    stepsDir: STEPS,
    clock: fakeClock(),
    host: 'may-thu',
    engineVersion: '0.1.0',
    tool: { name: '@gamestudio/cli', version: '0.0.0' },
  });

const publish = (dir: string) => runPublish({ gameDir: dir, stepsDir: STEPS, clock: fakeClock() });

describe('phiên bản dữ liệu, impact, xuất bản lần hai', { timeout: 300_000 }, () => {
  it('AC-CR01-06 / TC-CLI-09: publish/2 có previousVersion 1, changes 3 mục, publish/1 giữ nguyên', async () => {
    const g = game();
    expect(publish(g).exit).toBe(EXIT.NEEDS_CONFIRM); // chưa build
    const b1 = await build(g);
    expect(b1.exit, b1.report.warnings.join('\n')).toBe(EXIT.OK);
    expect(b1.dataVersion).toBe(1);
    expect(runImpact({ gameDir: g, stepsDir: STEPS })).toMatchObject({
      ok: true,
      report: { changed: [], dataVersion: 1 },
    });

    const p1 = publish(g);
    expect(p1.exit, p1.message).toBe(EXIT.OK);
    expect(p1.publish).toMatchObject({ schema: 'publish/1', publishVersion: 1, dataVersion: 1, changes: [] });
    expect(p1.publish?.previousVersion).toBeUndefined();
    const m1 = readFileSync(join(g, 'publish/1/manifest.json'));

    // Đổi 3 đối tượng: tiêu đề game, giờ mốc 'sang', hậu kỳ.
    patch(g, 'game.json', (d) => ({ ...d, title: 'Game mẫu 2' }));
    patch(g, 'world.json', (d) => ({
      ...d,
      timeOfDay: (d['timeOfDay'] as { id: string; hour: number }[]).map((t) =>
        t.id === 'sang' ? { ...t, hour: 6 } : t,
      ),
      postFx: { toneMapping: 'aces', bloom: true },
    }));
    const imp = runImpact({ gameDir: g, stepsDir: STEPS });
    expect(imp.ok && imp.report).toMatchObject({
      dataVersion: 1,
      nextVersion: 2,
      changed: ['/game.json/title', '/world.json/postFx/bloom', '/world.json/timeOfDay/0/hour'],
      // T-0037 (CR-07): packager v7 chép timeOfDay/atmosphere/postFx/weather vào manifest.runtime → đổi hậu kỳ cần
      // đóng gói lại (chỉ packager, ~giây), không còn "chỉ runtime".
      pointersRuntime: [],
    });
    // T-0050 (E5): lighting.bake đọc timeOfDay → nướng lại theo zone (mốc không đổi mặt trời lấy cache), rồi đóng gói lại.
    expect(imp.ok && imp.report.buildSteps).toEqual(['lighting.bake', 'packager']);

    expect(publish(g).exit).toBe(EXIT.NEEDS_CONFIRM); // build chưa hiện hành (game.json đổi)
    const b2 = await build(g);
    expect(b2.exit).toBe(EXIT.OK);
    expect(b2.dataVersion).toBe(2);
    expect(readVersions(join(g, 'build')).map((v) => v.n)).toEqual([1, 2]);

    const p2 = publish(g);
    expect(p2.exit, p2.message).toBe(EXIT.OK);
    expect(p2.publish).toMatchObject({ publishVersion: 2, previousVersion: 1, dataVersion: 2 });
    expect(p2.publish?.changes).toEqual([
      { kind: 'sua', file: 'game.json', objectId: '', fields: ['title'] },
      { kind: 'sua', file: 'world.json', objectId: '', fields: ['postFx'] },
      { kind: 'sua', file: 'world.json', objectId: 'timeOfDay/sang', fields: ['hour'] },
    ]);
    expect(readFileSync(join(g, 'publish/1/manifest.json')).equals(m1)).toBe(true);
    expect(existsSync(join(g, 'publish/2/.source-data.json.zst'))).toBe(true);
  });
});
