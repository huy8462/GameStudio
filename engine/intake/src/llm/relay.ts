// RelayLlmClient (CR-13, ADR-035 mục 4–5; cùng cơ chế phát lại với HandoffLlmClient MOD-INT-19, DTO-INT-09).
// Không dùng node:* (dùng được ở web/api). Lời gọi thứ k: có kết quả đã ghi → kiểm outputSchema rồi trả; chưa có →
// HANDOFF_PENDING kèm `request` (intake-handoff/1, ảnh base64) để trình duyệt chuyển cho cầu nối Claude Code trên máy
// người dùng. Máy chủ không gọi Claude và không thấy thông tin đăng nhập.
import { validateOutput } from '../schemas/index.js';
import type { Result } from '../types.js';
import { err } from '../types.js';
import type { ContentPart, LlmClient, LlmRequest, LlmResult } from './types.js';

export const RELAY_SCHEMA = 'intake-handoff/1';

export type RelayPart = { type: 'text'; text: string } | { type: 'image'; name: string; mime: string; base64: string };

export interface RelayRequestJson {
  schema: typeof RELAY_SCHEMA;
  n: number;
  task: string;
  system: string;
  messages: { role: 'user' | 'assistant'; content: string | RelayPart[] }[];
  outputSchema: object;
  maxOutputTokens: number;
  promptVersion: string;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** base64 thuần (không Buffer/btoa) để chạy cả Node lẫn trình duyệt. */
export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += B64.charAt((n >> 18) & 63) + B64.charAt((n >> 12) & 63);
    out += b === undefined ? '=' : B64.charAt((n >> 6) & 63);
    out += c === undefined ? '=' : B64.charAt(n & 63);
  }
  return out;
}

export function toRelayRequest(req: LlmRequest, n: number): RelayRequestJson {
  return {
    schema: RELAY_SCHEMA,
    n,
    task: req.task,
    system: req.system,
    messages: req.messages.map((m) => ({
      role: m.role,
      content:
        typeof m.content === 'string'
          ? m.content
          : m.content.map((p: ContentPart): RelayPart =>
              p.type === 'text' ? p : { type: 'image', name: p.name, mime: p.mime, base64: toBase64(p.bytes) },
            ),
    })),
    outputSchema: req.outputSchema,
    maxOutputTokens: req.maxOutputTokens,
    promptVersion: req.promptVersion,
  };
}

export class RelayLlmClient implements LlmClient {
  private n = 0;

  /** answers: dữ liệu `data` đã nhận cho lời gọi 1..k của lần chạy (đọc từ CSDL theo phiên). */
  constructor(private readonly answers: ReadonlyMap<number, unknown>) {}

  /** Số lời gọi đã thực hiện trong lần phát lại này. */
  get calls(): number {
    return this.n;
  }

  complete<T = unknown>(req: LlmRequest): Promise<Result<LlmResult<T>>> {
    const k = ++this.n;
    if (!this.answers.has(k)) {
      return Promise.resolve(
        err('HANDOFF_PENDING', `Chờ cầu nối Claude Code trả lời lời gọi ${k}`, {
          n: k,
          request: toRelayRequest(req, k),
        }),
      );
    }
    const data = this.answers.get(k);
    const errors = validateOutput(req.outputSchema, data);
    if (errors.length > 0) {
      const msg = errors.map((e) => `${e.instancePath} ${e.message}`).join('; ');
      return Promise.resolve(err('HANDOFF_INVALID', `Kết quả lời gọi ${k} sai outputSchema: ${msg}`, { n: k, errors }));
    }
    return Promise.resolve({ ok: true, value: { data: data as T, answeredBy: 'claude-code-bridge' } });
  }
}
