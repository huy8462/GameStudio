#!/usr/bin/env node
// gs-bridge: chạy cầu nối trên máy người dùng (CR-13 IF-WEB-07, ADR-035 mục 5).
// Dùng: gs-bridge --origin https://studio.example [--port 47615] [--model sonnet] [--claude <đường dẫn>] [--unpair]
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { BRIDGE_DEFAULT_PORT } from '@gamestudio/web-shared';

import { findClaude, spawnRunner } from './claude.js';
import { Pairing } from './pairing.js';
import { BRIDGE_VERSION, createBridgeServer } from './server.js';

const { values } = parseArgs({
  options: {
    origin: { type: 'string', multiple: true },
    port: { type: 'string' },
    model: { type: 'string' },
    claude: { type: 'string' },
    unpair: { type: 'boolean' },
    'timeout-s': { type: 'string' },
  },
});

const port = Number(values.port ?? BRIDGE_DEFAULT_PORT);
const origins = values.origin ?? (process.env['GS_STUDIO_ORIGIN'] ? [process.env['GS_STUDIO_ORIGIN']] : []);
const log = (line: string): void => console.log(`[gs-bridge] ${line}`);
const pairing = new Pairing(join(homedir(), '.gamestudio-bridge', 'pairing.json'), Date.now, (code) =>
  log(`Mã ghép đôi (10 phút): ${code}`),
);
if (values.unpair) {
  pairing.clear();
  log('Đã xoá mọi ghép đôi.');
  process.exit(0);
}
if (origins.length === 0) {
  log('Cần --origin <địa chỉ Web Studio> (ví dụ https://studio.example).');
  process.exit(2);
}
const bin = findClaude(values.claude);
if (!bin) log('Không tìm thấy Claude Code. Cài bản gốc rồi chạy `claude` một lần để đăng nhập.');
const timeoutMs = Number(values['timeout-s'] ?? 300) * 1000;

createBridgeServer({
  port,
  origins,
  model: values.model ?? 'sonnet',
  pairing,
  claude: bin ? { installed: true, ...(bin.version ? { version: bin.version } : {}) } : { installed: false },
  run: spawnRunner(bin?.path ?? 'claude', timeoutMs),
  now: Date.now,
  log,
}).listen(port, '127.0.0.1', () => log(`v${BRIDGE_VERSION} nghe 127.0.0.1:${port}, Origin: ${origins.join(', ')}`));
