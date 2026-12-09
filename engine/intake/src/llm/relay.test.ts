// CR-13 (ADR-035 mục 4–5): RelayLlmClient phát lại như HandoffLlmClient nhưng không dùng tệp; ClaudeCodeCliClient
// dựng đúng tham số `claude -p` và đọc structured_output/usage. Không có khoá hay token nào trong luồng.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { analyze } from '../session.js';
import { MemoryIntakeStore } from '../store.js';
import { ANALYSIS_1, DESC_1, TEMPLATE } from '../test-fixtures.js';
import type { Deps } from '../types.js';
import { buildClaudeArgs, ClaudeCodeCliClient, parseClaudeOutput, runClaudeRequest } from './claude-cli.js';
import { RelayLlmClient, toBase64, type RelayRequestJson } from './relay.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'gs-relay-'));
  dirs.push(d);
  return d;
};

const deps = (answers: Map<number, unknown>): Deps => ({
  llm: new RelayLlmClient(answers),
  store: new MemoryIntakeStore(),
  clock: { now: () => Date.UTC(2026, 11, 9) },
  newId: () => 'phien-relay',
  template: TEMPLATE,
});

describe('RelayLlmClient', () => {
  it('chưa có kết quả → HANDOFF_PENDING kèm request (ảnh base64); sai schema → HANDOFF_INVALID; đúng → lời gọi 2', async () => {
    const img = { name: 'phac-thao.png', mime: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) };
    const r1 = await analyze({ description: DESC_1, images: [img] }, deps(new Map()));
    expect(r1.ok).toBe(false);
    const d1 = !r1.ok ? (r1.error.detail as { n: number; request: RelayRequestJson }) : undefined;
    expect(d1?.n).toBe(1);
    expect(d1?.request).toMatchObject({ schema: 'intake-handoff/1', n: 1, task: 'analyze' });
    expect(JSON.stringify(d1?.request.messages)).toContain(toBase64(img.bytes));

    const bad = await analyze({ description: DESC_1, images: [img] }, deps(new Map([[1, { x: 1 }]])));
    expect(!bad.ok && bad.error.code).toBe('HANDOFF_INVALID');

    const r2 = await analyze({ description: DESC_1, images: [img] }, deps(new Map([[1, ANALYSIS_1]])));
    const d2 = !r2.ok ? (r2.error.detail as { n: number }) : undefined;
    expect(r2.ok || d2?.n === 2).toBe(true);
  });

  it('toBase64 khớp Buffer', () => {
    for (const len of [0, 1, 2, 3, 4, 5, 255]) {
      const b = new Uint8Array(Array.from({ length: len }, (_, i) => (i * 37) & 255));
      expect(toBase64(b)).toBe(Buffer.from(b).toString('base64'));
    }
  });
});

const REQ: RelayRequestJson = {
  schema: 'intake-handoff/1',
  n: 1,
  task: 'analyze',
  system: 'Hệ thống',
  messages: [{ role: 'user', content: 'Mô tả game' }],
  outputSchema: { type: 'object', properties: { a: { type: 'number' } }, required: ['a'] },
  maxOutputTokens: 1000,
  promptVersion: 'p1',
};

const OUT = JSON.stringify({
  type: 'result',
  subtype: 'success',
  is_error: false,
  structured_output: { a: 1 },
  total_cost_usd: 0.012,
  usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 5, cache_creation_input_tokens: 0 },
  modelUsage: { 'claude-sonnet-5-5': {} },
});

describe('ClaudeCodeCliClient', () => {
  it('tham số: -p, json, --json-schema, tắt công cụ, không lưu phiên; không có cờ khoá/token', () => {
    const a = buildClaudeArgs(REQ, { model: 'sonnet' }, false);
    expect(a.slice(0, 3)).toEqual(['-p', '--output-format', 'json']);
    expect(a[a.indexOf('--json-schema') + 1]).toBe(JSON.stringify(REQ.outputSchema));
    expect(a[a.indexOf('--tools') + 1]).toBe('');
    expect(a).toContain('--no-session-persistence');
    expect(a.join(' ')).not.toMatch(/key|token|bare/i);
    expect(buildClaudeArgs(REQ, { model: 'sonnet' }, true)[a.indexOf('--tools') + 1]).toBe('Read');
  });

  it('đọc structured_output + usage; lỗi đăng nhập → BRG_CLAUDE_AUTH; thiếu output → BRG_NO_OUTPUT', () => {
    expect(parseClaudeOutput(0, OUT, '')).toMatchObject({
      ok: true,
      data: { a: 1 },
      usage: { model: 'claude-sonnet-5-5', inTokens: 100, outTokens: 20, cacheReadTokens: 5, costUsd: 0.012 },
    });
    const auth = JSON.stringify({ is_error: true, result: 'Not logged in · Please run /login' });
    expect(parseClaudeOutput(1, auth, '')).toMatchObject({ ok: false, code: 'BRG_CLAUDE_AUTH' });
    expect(parseClaudeOutput(0, JSON.stringify({ is_error: false, result: 'x' }), '')).toMatchObject({
      ok: false,
      code: 'BRG_NO_OUTPUT',
    });
    expect(parseClaudeOutput(127, '', 'not found')).toMatchObject({ ok: false, code: 'BRG_CLAUDE_FAILED' });
  });

  it('runClaudeRequest ghi system.txt, ảnh; client kiểm outputSchema', async () => {
    const cwd = tmp();
    const seen: { args: string[]; stdin: string }[] = [];
    const run = (args: string[], stdin: string) => {
      seen.push({ args, stdin });
      return Promise.resolve({ code: 0, stdout: OUT, stderr: '' });
    };
    const req: RelayRequestJson = {
      ...REQ,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'xem ảnh' },
            { type: 'image', name: 'a b.png', mime: 'image/png', base64: 'iVBORw==' },
          ],
        },
      ],
    };
    const r = await runClaudeRequest(req, { model: 'sonnet' }, run, cwd);
    expect(r.ok).toBe(true);
    expect(readFileSync(join(cwd, 'system.txt'), 'utf8')).toBe('Hệ thống');
    expect(readFileSync(join(cwd, 'images', 'a_b.png')).length).toBe(4);
    expect(seen[0]?.stdin).toContain('images/a_b.png');

    const c = new ClaudeCodeCliClient({ model: 'sonnet' }, run, tmp);
    const ok = await c.complete({
      ...REQ,
      task: 'analyze',
      meta: { sessionId: 's' },
      messages: [{ role: 'user', content: 'x' }],
    });
    expect(ok.ok).toBe(true);
    const wrong = await c.complete({
      ...REQ,
      task: 'analyze',
      outputSchema: { type: 'object', required: ['b'] },
      meta: { sessionId: 's' },
      messages: [{ role: 'user', content: 'x' }],
    });
    expect(!wrong.ok && wrong.error.code).toBe('HANDOFF_INVALID');
  });
});
