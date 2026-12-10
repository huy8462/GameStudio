// Engine giả cho test worker (T-0075): hành vi theo data/game.json trường "fake" ({exit, sleepMs}).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, cpSync } from 'node:fs';
import { join } from 'node:path';

const [cmd, ...rest] = process.argv.slice(2);
const arg = (k) => {
  const i = rest.indexOf(k);
  return i >= 0 ? rest[i + 1] : undefined;
};
if (cmd === 'doctor') {
  console.log(JSON.stringify({ ok: true }));
  process.exit(Number(process.env.FAKE_DOCTOR_EXIT ?? 0));
}
const game = arg('--game');
const g = JSON.parse(readFileSync(join(game, 'data/game.json'), 'utf8'));
const fake = g.fake ?? {};
process.on('SIGTERM', () => process.exit(143));
const hasHash = (() => {
  try {
    readFileSync(join(game, 'brief/v1/hash.txt'));
    return true;
  } catch {
    return false;
  }
})();
if (cmd === 'build') {
  if (!hasHash) {
    console.error('ERR-INT-06 chưa xác nhận brief');
    process.exit(3);
  }
  // Như placement/animals thật: thiếu assets/registry.json hoặc tệp asset → thoát 4 (T-0097).
  for (const f of fake.needAssets ?? [])
    if (!existsSync(join(game, 'assets', f))) {
      console.error(`asset ${f} không có trong registry`);
      process.exit(4);
    }
  // Như engine thật: bỏ bake mà chưa có bake cũ → packager thiếu đầu vào, thoát 4 (T-0096). Worker chỉ giữ cờ khi có bake.
  if (rest.includes('--skip-bake')) {
    console.error("bước phụ thuộc 'lighting.bake@z1' chưa build");
    process.exit(4);
  }
  let hits;
  try {
    hits = JSON.parse(readFileSync(join(game, 'build/cache/index.json'), 'utf8')).entries.length;
  } catch {
    hits = 0;
  }
  console.error('[terrain.mesh@z1] 50% đang dựng');
  await new Promise((r) => setTimeout(r, fake.sleepMs ?? 0));
  console.error('[terrain.mesh@z1] 100% xong');
  mkdirSync(join(game, 'build/cache'), { recursive: true });
  writeFileSync(join(game, 'build/manifest.json'), JSON.stringify({ zones: ['z1'] }));
  writeFileSync(join(game, 'build/cache/index.json'), JSON.stringify({ entries: [{ step: 'terrain.mesh' }] }));
  console.log(
    JSON.stringify({
      schema: 'report/1',
      steps: [{ step: 'terrain.mesh', status: hits ? 'cache' : 'ok' }],
      args: rest,
    }),
  );
  process.exit(fake.exit ?? 0);
}
if (cmd === 'upgrade') {
  const ws = join(game, '.upgrade/t1');
  mkdirSync(ws, { recursive: true });
  cpSync(join(game, 'data'), join(ws, 'data'), { recursive: true });
  const gj = JSON.parse(readFileSync(join(ws, 'data/game.json'), 'utf8'));
  gj.engineVersion = '0.2.0';
  writeFileSync(join(ws, 'data/game.json'), JSON.stringify(gj));
  console.log(JSON.stringify({ schema: 'upgrade/1', candidateDir: ws }));
  process.exit(0);
}
if (cmd === 'publish') {
  // W4: bản trước ở publish/<n>/ → n+1; thay đổi = 1 khi có bản trước.
  const prev = (() => {
    try {
      return Math.max(
        0,
        ...readdirSync(join(game, 'publish'))
          .map(Number)
          .filter((x) => x > 0),
      );
    } catch {
      return 0; // chưa có bản trước
    }
  })();
  const n = prev + 1;
  const dir = join(game, 'publish', String(n));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ schema: 'manifest/1' }));
  writeFileSync(join(dir, '.source-data.json.zst'), 'nguon');
  const publish = {
    schema: 'publish/1',
    gameId: g.id,
    publishVersion: n,
    ...(prev ? { previousVersion: prev } : {}),
    engineVersion: '0.1.0',
    dataVersion: 1,
    notMet: false,
    changes: prev ? [{ kind: 'npc', id: 'a', op: 'sua' }] : [],
  };
  writeFileSync(join(dir, 'publish.json'), JSON.stringify(publish));
  console.log(JSON.stringify({ exit: 0, message: 'ok', publish }));
  process.exit(fake.publishExit ?? 0);
}
if (cmd === 'qa') {
  console.log(
    JSON.stringify({ result: fake.qa ?? 'pass', views: fake.qa === 'fail' ? [{ id: 'v1', status: 'fail' }] : [] }),
  );
  process.exit(fake.qaExit ?? 0);
}
console.error(`lệnh lạ ${cmd}`);
process.exit(5);
