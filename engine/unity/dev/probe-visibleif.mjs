// T-0065 (điều kiện G-E7; PSC-CHR-07, MOD-CHR-10, FR-QA-08): kiểm NavMesh dựng lại khi vật visibleIf hiện ra lúc đang chơi.
// Mở player (mode=test, nosave) với gói mới nhất của game trong Chromium headless, chờ NavMesh zone dựng xong, đo đoạn thử
// (navprobe), bật cờ (setflag) rồi chờ dựng lại và đo lại. In MỘT dòng JSON {before, after, errors}.
// Dùng: node engine/unity/dev/probe-visibleif.mjs <thư mục game> <cờ,cờ…> "<x0,z0,x1,z1>;<…>" [thư mục player]
// Ví dụ nơi trú game mẫu: node engine/unity/dev/probe-visibleif.mjs games/lu-khach-khoi-vuong khung,tuong,mai "4,-8,20,-8;12,-16,12,0"
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

import { latestPackDir } from '../../cli/dist/commands/qa.js';
import { serve } from '../../qa/dist/visual/capture.js';

const here = dirname(fileURLToPath(import.meta.url));
const gameDir = resolve(process.argv[2] ?? '.');
const flags = (process.argv[3] ?? '').split(',').filter(Boolean);
const lines = (process.argv[4] ?? '').split(';').filter(Boolean);
const playerDir = resolve(process.argv[5] ?? join(here, '../Build/player'));
const timeoutMs = Number(process.env.GS_CHECK_TIMEOUT_MS ?? 900_000);

const packDir = latestPackDir(gameDir);
if (!packDir) throw new Error('chưa có gói (engine build)');
const { server, base } = await serve(playerDir, packDir);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const out = { flags, before: [], after: [], errors: [], waitedMs: 0 };
const probes = [];
try {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => out.errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => {
    const t = m.text();
    if (t.includes('GS_NAVPROBE ')) probes.push(JSON.parse(t.slice(t.indexOf('GS_NAVPROBE ') + 12)));
    else if (m.type() === 'error' && !/Shader|texture format|INVALID_ENUM|GPU stall/.test(t))
      out.errors.push(t.slice(0, 300));
  });
  await page.goto(`${base}?manifest=pkg/manifest.json&autoplay=1&nosave=1&mode=test&tier=thap&dpr=1`, {
    waitUntil: 'load',
    timeout: 60_000,
  });
  await page.waitForFunction(() => ['DangChay', 'Loi'].includes(globalThis.__GS_STATE__), null, {
    timeout: timeoutMs,
    polling: 500,
  });
  const send = (cmd) => page.evaluate((c) => globalThis.__gsUnity.SendMessage('GameStudio', 'UiCommand', c), cmd);
  const probeAll = async () => {
    const res = [];
    for (const l of lines) {
      const k = probes.length;
      await send(`navprobe:${l}`);
      for (let i = 0; i < 100 && probes.length <= k; i++) await page.waitForTimeout(50);
      res.push({ line: l, ...probes[k] });
    }
    return res;
  };
  const t0 = performance.now();
  const waitDone = async (needRebuild) => {
    for (;;) {
      const r = await probeAll();
      if (r[0]?.allDone && (!needRebuild || r[0].rebuilds > 0)) return r;
      if (performance.now() - t0 > timeoutMs) return r;
      await page.waitForTimeout(2000);
    }
  };
  out.before = await waitDone(false);
  for (const f of flags) await send(`setflag:${f}`);
  await page.waitForTimeout(500);
  out.after = await waitDone(true);
  out.waitedMs = Math.round(performance.now() - t0);
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out));
