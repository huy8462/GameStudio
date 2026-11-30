// T-0044 (MOD-AST-10 turntable; PSC-AST-06; FR-AST-31; DTO-AST-07). Chụp turntable 4 góc (0°, 90°, 180°, 270°) của một
// glb bằng bản build Unity player ở chế độ ?turntable= (ánh sáng studio cố định), canvas 512², Chromium SwiftShader dùng
// chung cho cả lô. Trang gửi TurntableYaw rồi chờ player báo turntable-frame/1 đúng góc mới chụp. Lưới ảnh duyệt lô
// (FR-AST-35): ghép ảnh 0° của nhiều asset thành một PNG.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { chromium } from '@playwright/test';

import { serve } from './visual/capture.js';
import { decodePng, encodePng, type Rgba } from './visual/png.js';

export const YAWS = [0, 90, 180, 270] as const;

type PerfMsg = { schema?: string; yaw?: number; size?: number[]; radius?: number };

/** `assets` là gốc phục vụ ở /pkg/; mỗi mục là đường dẫn glb tương đối trong đó. Trả {glb: [4 ảnh PNG]}. */
export async function captureTurntables(
  playerDir: string,
  assetsDir: string,
  glbs: readonly string[],
  outDirOf: (glb: string) => string,
  o: { timeoutMs?: number; size?: number } = {},
): Promise<Map<string, { files: string[]; size?: number[] }>> {
  const { server, base } = await serve(playerDir, assetsDir);
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const out = new Map<string, { files: string[]; size?: number[] }>();
  const px = o.size ?? 512;
  try {
    for (const glb of glbs) {
      const page = await browser.newPage({ viewport: { width: px, height: px }, deviceScaleFactor: 1 });
      await page.goto(`${base}?turntable=${encodeURIComponent(`pkg/${glb}`)}&dpr=1&manifest=none.json`, {
        waitUntil: 'load',
        timeout: 60_000,
      });
      await page.waitForFunction(
        () => {
          const g = globalThis as { __GS_PERF__?: PerfMsg; __GS_STATE__?: string };
          return g.__GS_STATE__ === 'Loi' || g.__GS_PERF__?.schema === 'turntable-ready/1';
        },
        null,
        { timeout: o.timeoutMs ?? 240_000, polling: 250 },
      );
      const ready = (await page.evaluate(() => (globalThis as { __GS_PERF__?: PerfMsg }).__GS_PERF__)) ?? {};
      if ((await page.evaluate(() => (globalThis as { __GS_STATE__?: string }).__GS_STATE__)) === 'Loi')
        throw new Error(`player lỗi khi nạp ${glb}`);
      await page.addStyleTag({ content: 'body *{visibility:hidden!important} canvas{visibility:visible!important}' });
      const dir = outDirOf(glb);
      mkdirSync(dir, { recursive: true });
      const files: string[] = [];
      for (const yaw of YAWS) {
        await page.evaluate((y) => {
          (globalThis as { __GS_PERF__?: unknown }).__GS_PERF__ = undefined;
          (
            globalThis as unknown as { __gsUnity: { SendMessage: (a: string, b: string, c: string) => void } }
          ).__gsUnity.SendMessage('GameStudio', 'TurntableYaw', String(y));
        }, yaw);
        await page.waitForFunction((y) => (globalThis as { __GS_PERF__?: PerfMsg }).__GS_PERF__?.yaw === y, yaw, {
          timeout: 60_000,
          polling: 100,
        });
        const canvas = await page.$('canvas');
        const f = join(dir, `${yaw}.png`);
        writeFileSync(f, await (canvas ?? page).screenshot({ type: 'png' }));
        files.push(f);
      }
      out.set(glb, { files, ...(ready.size ? { size: ready.size } : {}) });
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  return out;
}

/** Lưới ảnh (FR-AST-35): ảnh cùng cỡ, `cols` cột, nền xám. */
export function contactSheet(pngs: readonly string[], cols: number): Buffer {
  const imgs: Rgba[] = pngs.map((p) => decodePng(readFileSync(p)));
  const w = imgs[0]?.width ?? 1;
  const h = imgs[0]?.height ?? 1;
  const rows = Math.ceil(imgs.length / cols);
  const W = cols * w;
  const H = rows * h;
  const data = new Uint8Array(W * H * 4).fill(96);
  imgs.forEach((im, k) => {
    const ox = (k % cols) * w;
    const oy = Math.floor(k / cols) * h;
    for (let y = 0; y < Math.min(h, im.height); y++)
      data.set(
        im.data.subarray(y * im.width * 4, y * im.width * 4 + Math.min(w, im.width) * 4),
        ((oy + y) * W + ox) * 4,
      );
  });
  return encodePng({ width: W, height: H, data });
}
