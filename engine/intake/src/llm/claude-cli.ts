// ClaudeCodeCliClient (ADR-035 mục 1, 4; CR-13 IF-WEB-07). Chỉ Node: chạy `claude -p` trên máy người dùng (cầu nối
// cục bộ web/bridge hoặc CLI). Không truyền, đọc hay ghi thông tin đăng nhập: Claude Code tự dùng phiên đăng nhập của
// người dùng. Công cụ tắt hết (chỉ bật Read khi có ảnh, trong thư mục làm việc tạm của phiên).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { validateOutput } from '../schemas/index.js';
import type { Result } from '../types.js';
import { err } from '../types.js';
import { toRelayRequest, type RelayRequestJson } from './relay.js';
import type { LlmClient, LlmRequest, LlmResult } from './types.js';

export interface ClaudeRun {
  /** args không gồm tên chương trình; stdin là lời nhắc; cwd là thư mục tạm của phiên. */
  (args: string[], stdin: string, cwd: string): Promise<{ code: number | null; stdout: string; stderr: string }>;
}

export interface ClaudeCliOptions {
  model: string;
  maxTurns?: number;
}

export interface ClaudeUsage {
  model: string;
  inTokens: number;
  outTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

export type ClaudeFailure = 'BRG_CLAUDE_AUTH' | 'BRG_CLAUDE_FAILED' | 'BRG_NO_OUTPUT';

export type ClaudeOutcome =
  { ok: true; data: unknown; usage: ClaudeUsage } | { ok: false; code: ClaudeFailure; message: string };

/** Ghi ảnh vào <cwd>/images, trả lời nhắc dạng văn bản và cờ có ảnh. */
export function writePrompt(req: RelayRequestJson, cwd: string): { prompt: string; hasImages: boolean } {
  let hasImages = false;
  const blocks = req.messages.map((m) => {
    const parts =
      typeof m.content === 'string'
        ? [m.content]
        : m.content.map((p) => {
            if (p.type === 'text') return p.text;
            hasImages = true;
            const safe = p.name.replace(/[^\w.-]/g, '_');
            mkdirSync(join(cwd, 'images'), { recursive: true });
            writeFileSync(join(cwd, 'images', safe), Buffer.from(p.base64, 'base64'));
            return `[Ảnh đính kèm: images/${safe} — dùng công cụ Read để xem]`;
          });
    return req.messages.length === 1 ? parts.join('\n') : `[${m.role}]\n${parts.join('\n')}`;
  });
  return { prompt: blocks.join('\n\n'), hasImages };
}

export function buildClaudeArgs(req: RelayRequestJson, o: ClaudeCliOptions, hasImages: boolean): string[] {
  return [
    '-p',
    '--output-format',
    'json',
    '--json-schema',
    JSON.stringify(req.outputSchema),
    '--model',
    o.model,
    '--max-turns',
    String(o.maxTurns ?? (hasImages ? 6 : 3)),
    '--no-session-persistence',
    '--system-prompt-file',
    'system.txt',
    '--tools',
    hasImages ? 'Read' : '',
    '--permission-mode',
    'dontAsk',
    '--strict-mcp-config',
  ];
}

const AUTH_HINT = /(log ?in|logged in|authenticat|api key|unauthori[sz]ed|\/login)/i;

/** Đọc JSON của `claude -p --output-format json` (trường structured_output, usage, total_cost_usd, modelUsage). */
export function parseClaudeOutput(code: number | null, stdout: string, stderr: string): ClaudeOutcome {
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(stdout) as Record<string, unknown>;
  } catch {
    const text = `${stdout}\n${stderr}`.slice(0, 300);
    return AUTH_HINT.test(text)
      ? { ok: false, code: 'BRG_CLAUDE_AUTH', message: 'Claude Code chưa đăng nhập' }
      : { ok: false, code: 'BRG_CLAUDE_FAILED', message: `claude thoát ${String(code)}` };
  }
  const result = typeof o['result'] === 'string' ? o['result'] : '';
  if (o['is_error'] === true || code !== 0) {
    return AUTH_HINT.test(result)
      ? { ok: false, code: 'BRG_CLAUDE_AUTH', message: 'Claude Code chưa đăng nhập' }
      : { ok: false, code: 'BRG_CLAUDE_FAILED', message: `claude lỗi (${String(o['subtype'] ?? code)})` };
  }
  if (!('structured_output' in o))
    return { ok: false, code: 'BRG_NO_OUTPUT', message: 'Claude Code không trả structured_output' };
  const u = (o['usage'] ?? {}) as Record<string, unknown>;
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const models = Object.keys((o['modelUsage'] ?? {}) as object);
  return {
    ok: true,
    data: o['structured_output'],
    usage: {
      model: models[0] ?? 'unknown',
      inTokens: num(u['input_tokens']),
      outTokens: num(u['output_tokens']),
      cacheReadTokens: num(u['cache_read_input_tokens']),
      cacheWriteTokens: num(u['cache_creation_input_tokens']),
      costUsd: num(o['total_cost_usd']),
    },
  };
}

/** Chạy một yêu cầu relay trong thư mục tạm `cwd` (nơi gọi tạo và dọn). */
export async function runClaudeRequest(
  req: RelayRequestJson,
  o: ClaudeCliOptions,
  run: ClaudeRun,
  cwd: string,
): Promise<ClaudeOutcome> {
  const { prompt, hasImages } = writePrompt(req, cwd);
  writeFileSync(join(cwd, 'system.txt'), req.system);
  const r = await run(buildClaudeArgs(req, o, hasImages), prompt, cwd);
  return parseClaudeOutput(r.code, r.stdout, r.stderr);
}

/** LlmClient chạy trực tiếp Claude Code (CLI `--llm claude-cli` sau này); `workdir()` cấp thư mục tạm mỗi lời gọi. */
export class ClaudeCodeCliClient implements LlmClient {
  private n = 0;
  constructor(
    private readonly o: ClaudeCliOptions,
    private readonly run: ClaudeRun,
    private readonly workdir: () => string,
  ) {}

  async complete<T = unknown>(req: LlmRequest): Promise<Result<LlmResult<T>>> {
    const k = ++this.n;
    const out = await runClaudeRequest(toRelayRequest(req, k), this.o, this.run, this.workdir());
    if (!out.ok) return err('ERR-INT-04', out.message, { n: k, code: out.code });
    const errors = validateOutput(req.outputSchema, out.data);
    if (errors.length > 0)
      return err('HANDOFF_INVALID', errors.map((e) => `${e.instancePath} ${e.message}`).join('; '), { n: k });
    return { ok: true, value: { data: out.data as T, answeredBy: 'claude-code-cli' } };
  }
}
