// Máy chủ cầu nối (CR-13 IF-WEB-07; ADR-035 Hệ quả: chỉ nghe 127.0.0.1, mã ghép đôi, kiểm Origin chống trang lạ gọi vào).
// Kiểm Host (chống DNS rebinding), Origin theo danh sách cho phép, token ghép đôi theo Origin; một lời gọi claude một lúc.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runClaudeRequest, type ClaudeRun } from '@gamestudio/intake/node';
import {
  BRIDGE_PROTOCOL,
  RELAY_SCHEMA,
  type BridgeErrorCode,
  type BridgeStatus,
  type RelayRequest,
  type RelayResult,
} from '@gamestudio/web-shared';

import type { Pairing } from './pairing.js';

export const BRIDGE_VERSION = '0.1.0';
export const MAX_BODY = 64 * 1024 * 1024;

export interface BridgeDeps {
  port: number;
  origins: readonly string[];
  model: string;
  pairing: Pairing;
  claude: { installed: boolean; version?: string };
  run: ClaudeRun;
  now: () => number;
  /** Ghi một dòng nhật ký (không chứa nội dung lời nhắc hay kết quả). */
  log: (line: string) => void;
}

const STATUS: Record<BridgeErrorCode, number> = {
  BRG_ORIGIN: 403,
  BRG_HOST: 421,
  BRG_UNPAIRED: 401,
  BRG_PAIR_CODE: 401,
  BRG_BUSY: 429,
  BRG_BAD_REQUEST: 400,
  BRG_CLAUDE_MISSING: 503,
  BRG_CLAUDE_AUTH: 503,
  BRG_CLAUDE_FAILED: 502,
  BRG_NO_OUTPUT: 502,
  BRG_TIMEOUT: 504,
};

function send(res: ServerResponse, code: number, body: unknown): void {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

const fail = (res: ServerResponse, code: BridgeErrorCode, message: string): void =>
  send(res, STATUS[code], { error: { code, message } });

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new Error('quá lớn');
    chunks.push(c as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function isRelayRequest(x: unknown): x is RelayRequest {
  const r = x as Partial<RelayRequest> | null;
  return (
    !!r &&
    r.schema === RELAY_SCHEMA &&
    typeof r.n === 'number' &&
    typeof r.system === 'string' &&
    Array.isArray(r.messages) &&
    typeof r.outputSchema === 'object' &&
    r.outputSchema !== null
  );
}

export function createBridgeServer(d: BridgeDeps): Server {
  const hosts = new Set([`127.0.0.1:${d.port}`, `localhost:${d.port}`]);
  let busy = false;

  return createServer((req, res) => {
    void (async () => {
      if (!hosts.has(req.headers.host ?? '')) return fail(res, 'BRG_HOST', 'Host không hợp lệ');
      const origin = req.headers.origin ?? '';
      if (!d.origins.includes(origin)) return fail(res, 'BRG_ORIGIN', 'Origin không được phép');
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('vary', 'Origin');
      if (req.method === 'OPTIONS') {
        res.setHeader('access-control-allow-methods', 'GET, POST');
        res.setHeader('access-control-allow-headers', 'content-type, authorization');
        res.setHeader('access-control-allow-private-network', 'true');
        res.setHeader('access-control-max-age', '600');
        res.statusCode = 204;
        return res.end();
      }
      const auth = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
      const paired = d.pairing.check(auth, origin);
      const path = (req.url ?? '').split('?')[0];

      if (req.method === 'GET' && path === '/v1/status') {
        const s: BridgeStatus = { protocol: BRIDGE_PROTOCOL, version: BRIDGE_VERSION, paired, claude: d.claude };
        return send(res, 200, s);
      }
      if (req.method === 'POST' && path === '/v1/pair') {
        const body = (await readJson(req).catch(() => null)) as { code?: unknown } | null;
        const token = typeof body?.code === 'string' ? d.pairing.pair(body.code, origin) : null;
        d.log(`pair ${token ? 'ok' : 'sai mã'} origin=${origin}`);
        return token ? send(res, 200, { token }) : fail(res, 'BRG_PAIR_CODE', 'Mã ghép đôi sai hoặc hết hạn');
      }
      if (req.method === 'POST' && path === '/v1/run') {
        if (!paired) return fail(res, 'BRG_UNPAIRED', 'Trình duyệt chưa ghép đôi với cầu nối');
        if (!d.claude.installed) return fail(res, 'BRG_CLAUDE_MISSING', 'Chưa cài Claude Code');
        const body = await readJson(req).catch(() => null);
        if (!isRelayRequest(body)) return fail(res, 'BRG_BAD_REQUEST', 'Yêu cầu không đúng intake-handoff/1');
        if (busy) return fail(res, 'BRG_BUSY', 'Cầu nối đang chạy một yêu cầu khác');
        busy = true;
        const cwd = mkdtempSync(join(tmpdir(), 'gs-bridge-'));
        const t0 = d.now();
        try {
          const out = await runClaudeRequest(body, { model: d.model }, d.run, cwd);
          const ms = d.now() - t0;
          d.log(`run task=${body.task} n=${body.n} ${out.ok ? 'ok' : out.code} ${ms}ms`);
          if (!out.ok) return fail(res, out.code, out.message);
          const r: RelayResult = { n: body.n, data: out.data, usage: { ...out.usage, latencyMs: ms } };
          return send(res, 200, r);
        } finally {
          busy = false;
          rmSync(cwd, { recursive: true, force: true });
        }
      }
      return fail(res, 'BRG_BAD_REQUEST', 'Không có đường dẫn này');
    })().catch((e: unknown) => {
      d.log(`lỗi ${(e as Error).message}`);
      if (!res.headersSent) fail(res, 'BRG_CLAUDE_FAILED', 'Lỗi cầu nối');
    });
  });
}
