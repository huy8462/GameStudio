// T-0039: engine upgrade (TC-CLI-07, FR-CLI-10): chuỗi migrate, áp lên bản sao rồi thay dữ liệu, giữ bản cũ; migrate lỗi
// → giữ nguyên; --no-apply để lại ứng viên. Build thật game mẫu nhỏ (~2 phút lần đầu, sau đó cache).
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { EXIT } from '../exit-codes.js';
import { fakeClock } from '../orchestrator/test-fixtures.js';
import { migrateChain, runUpgrade } from './run.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const STEPS = join(ROOT, 'engine/build/steps');
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function game(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gs-upgrade-'));
  dirs.push(dir);
  cpSync(join(ROOT, 'games/_template/data'), join(dir, 'data'), { recursive: true });
  const gp = join(dir, 'data/game.json');
  writeFileSync(
    gp,
    JSON.stringify({ ...JSON.parse(readFileSync(gp, 'utf8')), id: 'thu-nang-cap', engineVersion: '0.1.0' }),
  );
  mkdirSync(join(dir, 'assets/materials'), { recursive: true });
  writeFileSync(
    join(dir, 'assets/materials/_settings.json'),
    JSON.stringify({ size: 64, hdri: { equirectWidth: 128, face: 16, mips: 3, samples: 8, skyFace: 16 } }),
  );
  mkdirSync(join(dir, 'brief/v1'), { recursive: true });
  writeFileSync(join(dir, 'brief/v1/hash.txt'), `sha256:${'d'.repeat(64)}\n`);
  return dir;
}

const base = { stepsDir: STEPS, clock: fakeClock(), engineVersion: '0.1.0' };

describe('migrateChain', () => {
  it('chạy lần lượt n → n+1; thiếu bước → lỗi', () => {
    const list = [
      { from: 1, to: 2, apply: (d: Record<string, unknown>) => ({ ...d, a: 1 }) },
      { from: 2, to: 3, apply: (d: Record<string, unknown>) => ({ ...d, b: 2 }) },
    ];
    expect(migrateChain({}, 1, 3, list)).toEqual({ data: { a: 1, b: 2 }, done: ['1→2', '2→3'] });
    expect(() => migrateChain({}, 1, 4, list)).toThrow(/3 → 4/);
  });
});

describe('engine upgrade', { timeout: 400_000 }, () => {
  it('áp lên bản sao rồi thay data/ (giữ data.bak-*); migrate lỗi → giữ nguyên, thoát 4; --no-apply để lại ứng viên', async () => {
    const g = game();
    const before = readFileSync(join(g, 'data/world.json'), 'utf8');
    const bad = await runUpgrade({
      ...base,
      gameDir: g,
      toSchema: 2,
      migrations: [
        {
          from: 1,
          to: 2,
          apply: () => {
            throw new Error('migrate hỏng');
          },
        },
      ],
    });
    expect(bad.exit).toBe(EXIT.DATA);
    expect(bad.report.error?.step).toBe('migrate');
    expect(readFileSync(join(g, 'data/world.json'), 'utf8')).toBe(before);
    expect(existsSync(join(g, '.upgrade'))).toBe(false);
    expect(existsSync(join(g, '.upgrade.lock'))).toBe(false);

    const cand = await runUpgrade({ ...base, gameDir: g, noApply: true });
    expect(cand.exit, JSON.stringify(cand.report.error)).toBe(EXIT.OK);
    expect(cand.report.applied).toBe(false);
    expect(cand.report.candidateDir && existsSync(join(cand.report.candidateDir, 'data/game.json'))).toBe(true);
    rmSync(join(g, '.upgrade'), { recursive: true, force: true });

    const ok = await runUpgrade({ ...base, gameDir: g });
    expect(ok.exit).toBe(EXIT.OK);
    expect(ok.report).toMatchObject({
      applied: true,
      from: { schemaVersion: 1 },
      to: { engineVersion: '0.1.0', schemaVersion: 1 },
    });
    expect(readdirSync(g).filter((n) => n.startsWith('data.bak-'))).toHaveLength(1);
    expect(ok.report.rebuilt).toEqual([]); // dữ liệu không đổi → toàn cache
  });
});
