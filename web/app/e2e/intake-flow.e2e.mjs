// E2E W1 (G-W1 "tạo được game mới từ chat"; UC-WEB-02, UC-WEB-03; CR-13 IF-WEB-07): trình duyệt thật + api thật +
// cầu nối thật với `claude` giả (trả fixtures theo outputSchema). Cần: api đang chạy với PUBLIC_ORIGIN=http://localhost:4173,
// GS_DEV_LOGIN=1, và `vite preview --port 4173` (proxy /api). Chạy: node web/app/e2e/intake-flow.e2e.mjs
// Biến: E2E_ORIGIN, E2E_REAL_CLAUDE=1 (Claude Code thật), E2E_DESC, PW_CHROMIUM (đường dẫn Chromium), E2E_SHOT.
import { readFileSync } from 'node:fs';

import { chromium } from '@playwright/test';

import { createBridgeServer, findClaude, Pairing, spawnRunner } from '../../bridge/dist/index.js';

const FX = JSON.parse(readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'));
const ORIGIN = process.env.E2E_ORIGIN ?? 'http://localhost:4173';
/** E2E_REAL_CLAUDE=1: dùng Claude Code thật trên máy này (G-W1 m1), mỗi lời gọi có thể mất vài chục giây. */
const REAL = process.env.E2E_REAL_CLAUDE === '1';
const WAIT = REAL ? 600_000 : 30_000;
const bin = REAL ? findClaude() : null;
if (REAL && !bin) throw new Error('Không tìm thấy claude');
const PORT = 47615;

/** `claude` giả: chọn đáp án theo outputSchema (analysis → fields, clarify → questions, brief → title). */
const fakeRun = (args) => {
  const schema = JSON.parse(args[args.indexOf('--json-schema') + 1]);
  const req = schema.required ?? [];
  const data = req.includes('fields') ? FX.analysis : req.includes('questions') ? FX.clarify : FX.brief;
  const out = {
    is_error: false,
    structured_output: data,
    total_cost_usd: 0.01,
    usage: { input_tokens: 100, output_tokens: 20 },
    modelUsage: { 'claude-sonnet-5-5': {} },
  };
  return Promise.resolve({ code: 0, stdout: JSON.stringify(out), stderr: '' });
};

let code = '';
const pairing = new Pairing(null, Date.now, (c) => (code = c));
const bridge = createBridgeServer({
  port: PORT,
  origins: [ORIGIN],
  model: 'sonnet',
  pairing,
  claude: { installed: true, version: 'gia' },
  run: fakeRun,
  now: Date.now,
  log: () => undefined,
});
await new Promise((r) => bridge.listen(PORT, '127.0.0.1', r));

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const page = await browser.newPage();
const step = (s) => console.log(`- ${s}`);
try {
  await page.goto(`${ORIGIN}/#/login`);
  await page.getByText('Đăng nhập thử (studio-test)').click();
  await page.getByLabel('Email').fill('admin@thu.local');
  await page.getByRole('button', { name: 'Vào' }).click();
  await page.waitForSelector('text=Thư viện');
  step('đăng nhập thử: ok');

  await page.goto(`${ORIGIN}/#/cau-noi`);
  await page.getByLabel('Mã ghép đôi').fill(code);
  await page.getByRole('button', { name: 'Ghép đôi', exact: true }).click();
  await page.waitForSelector('text=đã ghép đôi');
  step('ghép đôi cầu nối: ok');

  await page.goto(`${ORIGIN}/#/tao`);
  await page.getByLabel(/Mô tả game/).fill(process.env.E2E_DESC ?? FX.DESC);
  await page.getByRole('button', { name: 'Gửi mô tả' }).click();
  // Mô hình thật có thể không hỏi gì; trả lời mặc định tối đa 2 vòng (QT-INT: ≤ 2 vòng hỏi).
  for (let round = 0; round < 3; round++) {
    await page.waitForSelector('text=/Cần làm rõ|Xác nhận và tạo game|Lỗi/', { timeout: WAIT });
    if (await page.getByRole('button', { name: 'Xác nhận và tạo game' }).count()) break;
    step(`vòng hỏi ${round + 1}: trả lời mặc định`);
    await page.getByRole('button', { name: 'Dùng mặc định cho câu còn lại' }).click();
    await page.waitForTimeout(500);
  }
  await page.waitForSelector('text=Xác nhận và tạo game', { timeout: WAIT });
  step('brief: ok');
  await page.getByRole('button', { name: 'Xác nhận và tạo game' }).click();
  await page.waitForURL(/#\/game\//);
  await page.waitForSelector('text=Đã tạo game');
  step(`tạo game: ${decodeURIComponent(page.url().split('#/game/')[1] ?? '')}`);
  await page.screenshot({ path: process.env.E2E_SHOT ?? 'e2e-w1.png' });
  console.log(JSON.stringify({ ok: true }));
} catch (e) {
  console.log(JSON.stringify({ ok: false, error: e.message.split('\n')[0] }));
  await page.screenshot({ path: process.env.E2E_SHOT ?? 'e2e-w1-loi.png' });
  process.exitCode = 1;
} finally {
  await browser.close();
  bridge.close();
}
