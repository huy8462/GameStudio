// Giao thức cầu nối cục bộ Claude Code (IF-WEB-07 đề xuất ở CR-13; ADR-035 mục 5).
// Trình duyệt ↔ cầu nối trên 127.0.0.1; máy chủ Web Studio chỉ thấy yêu cầu/kết quả, không thấy thông tin đăng nhập.

export const BRIDGE_DEFAULT_PORT = 47615;
export const BRIDGE_PROTOCOL = 'gs-bridge/1';
export const RELAY_SCHEMA = 'intake-handoff/1';

/** Phần nội dung của một tin nhắn; ảnh gửi base64 (≤ 5 × 10 MB, EP-WEB-04). */
export type RelayContentPart =
  { type: 'text'; text: string } | { type: 'image'; name: string; mime: string; base64: string };

/** Một lời gọi mô hình đang chờ (cùng dạng req-<n>.json của HandoffLlmClient, DTO-INT-09). */
export interface RelayRequest {
  schema: typeof RELAY_SCHEMA;
  n: number;
  task: string;
  system: string;
  messages: { role: 'user' | 'assistant'; content: string | RelayContentPart[] }[];
  outputSchema: object;
  maxOutputTokens: number;
  promptVersion: string;
}

/** Bản ghi sử dụng do Claude Code báo (ước tính phía client; chi phí thuộc tài khoản người dùng). */
export interface RelayUsage {
  model: string;
  inTokens: number;
  outTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
  latencyMs: number;
}

export interface RelayResult {
  n: number;
  data: unknown;
  usage?: RelayUsage;
}

/** GET /v1/status. */
export interface BridgeStatus {
  protocol: typeof BRIDGE_PROTOCOL;
  version: string;
  paired: boolean;
  claude: { installed: boolean; version?: string };
}

export type BridgeErrorCode =
  | 'BRG_ORIGIN'
  | 'BRG_HOST'
  | 'BRG_UNPAIRED'
  | 'BRG_PAIR_CODE'
  | 'BRG_BUSY'
  | 'BRG_BAD_REQUEST'
  | 'BRG_CLAUDE_MISSING'
  | 'BRG_CLAUDE_AUTH'
  | 'BRG_CLAUDE_FAILED'
  | 'BRG_NO_OUTPUT'
  | 'BRG_TIMEOUT';

export interface BridgeError {
  error: { code: BridgeErrorCode; message: string };
}
