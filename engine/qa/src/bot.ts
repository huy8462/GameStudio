// T-0060 (MOD-QA-03 bot-runner; FR-QA-08, NFR-QA-02, AC-04-07): chạy bot playtest của player Unity (BotSystem, ?bot=) trong
// Chromium headless: bước thời gian cố định 1/20 s, camera tắt; chờ window.__GS_BOT__ (bot/1), gom lỗi console (bỏ cảnh báo
// GL/shader đã biết của SwiftShader). Kết quả lặp lại được theo seed (so hai lần chạy).
import { chromium } from '@playwright/test';

import { serve } from './visual/capture.js';

export interface BotReport {
  schema: 'bot/1';
  seed: number;
  durationS: number;
  targets: number;
  reached: number;
  distanceM: number;
  stuck: [number, number, number][];
  stuckCount: number;
  /** Lần bị chắn (dốc, bờ nước, nhà) rồi đổi hướng được: không phải lỗi. */
  blocked: number;
  falls: number;
  outOfBounds: number;
  penetrations: number;
  npcStuck: number;
  final: [number, number];
}

export interface BotRun {
  report: BotReport;
  consoleErrors: string[];
}

const BENIGN = [/Mismatch between texture format/, /ERROR: Shader/, /WebGL: INVALID_ENUM/, /GPU stall/];

export async function runBot(
  playerDir: string,
  packDir: string,
  o: { seed: number; durationS: number; goals?: [number, number][]; tier?: string; timeoutMs?: number },
): Promise<BotRun> {
  const { server, base } = await serve(playerDir, packDir);
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors: string[] = [];
  try {
    const page = await browser.newPage({ viewport: { width: 480, height: 270 }, deviceScaleFactor: 1 });
    page.on('console', (m) => {
      if (m.type() === 'error' && !BENIGN.some((re) => re.test(m.text()))) errors.push(m.text().slice(0, 300));
    });
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
    const goals = o.goals?.length ? `&botgoals=${o.goals.map((g) => g.join(',')).join(';')}` : '';
    await page.goto(
      `${base}?manifest=pkg/manifest.json&autoplay=1&nosave=1&mode=test&tier=${o.tier ?? 'thap'}&dpr=1&bot=${o.durationS}&botseed=${o.seed}${goals}`,
      { waitUntil: 'load', timeout: 60_000 },
    );
    await page.waitForFunction(
      () => {
        const g = globalThis as { __GS_BOT__?: unknown; __GS_STATE__?: string };
        return g.__GS_BOT__ !== undefined || g.__GS_STATE__ === 'Loi';
      },
      null,
      { timeout: o.timeoutMs ?? 3_600_000, polling: 1000 },
    );
    const report = await page.evaluate(() => (globalThis as { __GS_BOT__?: unknown }).__GS_BOT__);
    if (!report) throw new Error('player lỗi khi chạy bot');
    return { report: report as BotReport, consoleErrors: errors };
  } finally {
    await browser.close();
    server.close();
  }
}

/** So hai lần chạy cùng seed (NFR-QA-02): mọi trường trừ thời gian thực phải trùng. */
export function sameRun(a: BotReport, b: BotReport): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
