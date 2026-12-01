// T-0038 (MOD-QA-02 capture.ts; MOD-QA-01 server.ts, browser.ts): phục vụ bản build Unity player + gói game ở 127.0.0.1
// (COOP/COEP cho player đa luồng, ADR-038), mở Chromium headless, mỗi góc một lần nạp ?view=x,y,z,yaw,pitch, chờ player báo
// view-ready/1 (thời gian dừng, gió 0), chụp vùng canvas. Ảnh lặp lại được trên cùng máy (SwiftShader khi không có GPU).
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

import { chromium } from '@playwright/test';

export interface View {
  id: string;
  pos: [number, number, number];
  yaw: number;
  pitch: number;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.ktx2': 'image/ktx2',
  '.png': 'image/png',
  '.m4a': 'audio/mp4',
};

/** Máy chủ tĩnh: '/pkg/…' lấy từ packDir, còn lại từ playerDir. */
export function serve(playerDir: string, packDir: string): Promise<{ server: Server; base: string }> {
  const roots = { player: resolve(playerDir), pkg: resolve(packDir) };
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    const [root, rel] = path.startsWith('/pkg/') ? [roots.pkg, path.slice(5)] : [roots.player, path.slice(1)];
    let file = join(root, normalize(rel));
    if (!file.startsWith(root + sep) && file !== root) {
      res.writeHead(403).end();
      return;
    }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      'Content-Length': statSync(file).size,
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    });
    createReadStream(file).pipe(res);
  });
  return new Promise((ok) =>
    server.listen(0, '127.0.0.1', () => {
      const a = server.address();
      ok({ server, base: `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}/` });
    }),
  );
}

const STABLE_TRIES = 15;

export async function captureViews(
  playerDir: string,
  packDir: string,
  views: readonly View[],
  o: { tier?: string; timeoutMs?: number } = {},
): Promise<Map<string, Buffer>> {
  const { server, base } = await serve(playerDir, packDir);
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const shots = new Map<string, Buffer>();
  try {
    for (const v of views) {
      const page = await browser.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
      const q = `${v.pos.map((x) => x.toFixed(2)).join(',')},${v.yaw.toFixed(1)},${v.pitch.toFixed(1)}`;
      await page.goto(
        `${base}?manifest=pkg/manifest.json&autoplay=1&tier=${o.tier ?? 'vua'}&dpr=1&view=${encodeURIComponent(q)}${process.env['GS_QA_SHADOW'] ? '&viewshadow=1' : ''}${process.env['GS_QA_QUERY'] ?? ''}`,
        {
          waitUntil: 'load',
          timeout: 60_000,
        },
      );
      await page.waitForFunction(
        () => {
          const g = globalThis as { __GS_PERF__?: { schema?: string }; __GS_STATE__?: string };
          return g.__GS_PERF__?.schema === 'view-ready/1' || g.__GS_STATE__ === 'Loi';
        },
        null,
        { timeout: o.timeoutMs ?? 240_000, polling: 500 },
      );
      const state = await page.evaluate(() => (globalThis as { __GS_STATE__?: string }).__GS_STATE__);
      if (state === 'Loi') throw new Error(`player lỗi khi chụp góc ${v.id}`);
      if (process.env['GS_QA_DEBUG'])
        process.stderr.write(
          `qa: ${v.id} ${JSON.stringify(await page.evaluate(() => (globalThis as { __GS_PERF__?: unknown }).__GS_PERF__))}\n`,
        );
      // Ẩn mọi lớp HTML phủ (bảng perf, nút) để ảnh chỉ có canvas.
      await page.addStyleTag({ content: 'body *{visibility:hidden!important} canvas{visibility:visible!important}' });
      const canvas = await page.$('canvas');
      // Chờ ảnh đứng yên: tài nguyên nạp bất đồng bộ (cây, phần full) còn có thể tới sau view-ready. Chụp 2 s một lần
      // tới khi hai ảnh liên tiếp trùng byte (tối đa STABLE_TRIES lần).
      let shot = await (canvas ?? page).screenshot({ type: 'png' });
      for (let k = 0; k < STABLE_TRIES; k++) {
        await page.waitForTimeout(2000);
        const next = await (canvas ?? page).screenshot({ type: 'png' });
        const same = next.equals(shot);
        shot = next;
        if (same) {
          if (process.env['GS_QA_DEBUG']) process.stderr.write(`qa: ${v.id} đứng yên sau ${k + 1} lần\n`);
          break;
        }
        if (k === STABLE_TRIES - 1 && process.env['GS_QA_DEBUG']) process.stderr.write(`qa: ${v.id} chưa đứng yên\n`);
      }
      shots.set(v.id, shot);
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  return shots;
}
