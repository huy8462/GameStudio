// Client REST (MOD-WEB-20; IF-WEB-01): cookie phiên tự gửi (same-origin), lỗi DTO-WEB-01 thành ApiFailure.
import type { ApiError } from '@gamestudio/web-shared';

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly params?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export async function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (r.status === 204) return undefined as T;
  const j = (await r.json().catch(() => ({}))) as Partial<ApiError> & T;
  if (!r.ok) {
    const e = j.error;
    if (r.status === 401 && location.hash !== '#/login') location.hash = '#/login';
    throw new ApiFailure(r.status, e?.code ?? `HTTP ${r.status}`, e?.message ?? 'Lỗi không rõ', e?.params);
  }
  return j;
}
