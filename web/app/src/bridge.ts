// Client cầu nối cục bộ (CR-13 IF-WEB-07; ADR-035): trình duyệt gọi 127.0.0.1 của chính máy người dùng.
// Token ghép đôi lưu localStorage theo Origin; đây không phải thông tin đăng nhập Claude và không gửi lên máy chủ.
import {
  BRIDGE_DEFAULT_PORT,
  type BridgeError,
  type BridgeStatus,
  type RelayRequest,
  type RelayResult,
} from '@gamestudio/web-shared';

const KEY = 'gs.bridge';

interface Saved {
  port: number;
  token?: string;
}

export function saved(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>;
    return { port: typeof s.port === 'number' ? s.port : BRIDGE_DEFAULT_PORT, ...(s.token ? { token: s.token } : {}) };
  } catch {
    return { port: BRIDGE_DEFAULT_PORT };
  }
}

function save(s: Saved): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}

export class BridgeFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const s = saved();
  let r: Response;
  try {
    r = await fetch(`http://127.0.0.1:${s.port}${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(s.token ? { authorization: `Bearer ${s.token}` } : {}),
      },
    });
  } catch {
    throw new BridgeFailure('BRG_OFFLINE', 'Chưa thấy cầu nối trên máy này. Hãy chạy gs-bridge.');
  }
  const j = (await r.json().catch(() => ({}))) as T & Partial<BridgeError>;
  if (!r.ok) throw new BridgeFailure(j.error?.code ?? 'BRG_HTTP', j.error?.message ?? `HTTP ${r.status}`);
  return j;
}

export const bridgeStatus = (): Promise<BridgeStatus> => call<BridgeStatus>('/v1/status');

export async function pair(code: string, port?: number): Promise<void> {
  if (port) save({ port });
  const r = await call<{ token: string }>('/v1/pair', { method: 'POST', body: JSON.stringify({ code }) });
  save({ port: saved().port, token: r.token });
}

export function forget(): void {
  save({ port: saved().port });
}

/** Chạy một yêu cầu đang chờ trên máy người dùng; trả kết quả để gửi lại máy chủ. */
export const runOnBridge = (req: RelayRequest): Promise<RelayResult> =>
  call<RelayResult>('/v1/run', { method: 'POST', body: JSON.stringify(req) });
