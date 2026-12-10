// Bộ chặn theo thứ tự DDD-08 §3.1: giới hạn tần suất (PSC-WEB-12) → CSRF (FR-WEB-46: kiểm Origin cho phương thức
// ghi, cookie SameSite=Lax) → xác thực (PSC-WEB-01) → kiểm quyền (PSC-WEB-02, FR-WEB-05).
import { createHash } from 'node:crypto';

import type { FastifyReply, FastifyRequest } from 'fastify';

import { AppError, can, isGameAction, READ_ACTIONS, type GameAction, type GamePerm } from '@gamestudio/web-shared';

import type { AppDeps } from '../deps.js';
import type { GameRow, SessionUser } from './types.js';
import { loadGame } from '../services/games.js';
import { authenticate } from '../services/sessions.js';

export const COOKIE = 'gs_sid';

interface Bucket {
  tokens: number;
  at: number;
}
const LIMITS = { read: { cap: 600, perS: 10 }, write: { cap: 60, perS: 1 }, public: { cap: 30, perS: 0.5 } } as const;

export class RateLimiter {
  private readonly b = new Map<string, Bucket>();
  constructor(private readonly now: () => number) {}

  /** Trả số giây cần chờ (0 = cho qua). */
  take(key: string, kind: keyof typeof LIMITS): number {
    const { cap, perS } = LIMITS[kind];
    const t = this.now();
    const cur = this.b.get(key) ?? { tokens: cap, at: t };
    cur.tokens = Math.min(cap, cur.tokens + (Math.max(0, t - cur.at) / 1000) * perS); // đồng hồ lùi: không trừ
    cur.at = t;
    if (cur.tokens < 1) {
      this.b.set(key, cur);
      return Math.ceil((1 - cur.tokens) / perS);
    }
    cur.tokens -= 1;
    this.b.set(key, cur);
    if (this.b.size > 50_000) this.b.clear();
    return 0;
  }
}

const ipHash = (ip: string): string => createHash('sha256').update(ip).digest('hex').slice(0, 16);

export function guards(d: AppDeps) {
  const limiter = new RateLimiter(d.now);
  const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

  return async function guard(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
    const cfg = req.routeOptions.config;
    const action = cfg.action;
    if (!action) {
      if (!req.routeOptions.url) return; // 404: không có route
      throw new AppError('ERR-GEN-500', { requestId: req.id });
    }

    // CSRF: mọi phương thức ghi phải có Origin đúng (trình duyệt luôn gửi Origin cho fetch ghi).
    if (WRITE.has(req.method) && req.headers.origin !== d.config.publicOrigin) throw new AppError('ERR-WEB-04');

    req.user = (await authenticate(d, req.cookies[COOKIE])) ?? undefined;

    const kind = cfg.rate ?? (action === 'public' ? 'public' : WRITE.has(req.method) ? 'write' : 'read');
    const key = kind === 'public' || !req.user ? `ip:${ipHash(req.ip)}:${kind}` : `u:${req.user.id}:${kind}`;
    const wait = limiter.take(key, kind);
    if (wait > 0) throw new AppError('ERR-GEN-429', { giay: wait });

    if (action === 'public') return;
    if (!req.user) throw new AppError('ERR-WEB-03');
    if (action === 'authenticated') return;

    const u = req.user;
    if (cfg.gameParam && isGameAction(action)) {
      const id = (req.params as Record<string, string>)[cfg.gameParam] ?? '';
      const { game, perm } = await authorizeGame(d, u, id, action);
      req.game = game;
      req.perm = perm;
      return;
    }
    if (!can(u.role, null, action)) throw new AppError('ERR-WEB-04');
  };
}

/** Kiểm quyền theo game (PSC-WEB-02) cho route không có tham số game trong đường dẫn (vd /api/jobs/:id). */
export async function authorizeGame(
  d: AppDeps,
  u: SessionUser,
  gameId: string,
  action: GameAction,
): Promise<{ game: GameRow; perm: GamePerm | null }> {
  const found = await loadGame(d.db, gameId, u.id);
  // Không lộ sự tồn tại: không phải thành viên và không phải quản trị → 404.
  if (!found || (found.perm === null && u.role !== 'admin')) throw new AppError('ERR-GEN-404');
  const { game, perm } = found;
  if (game.status === 'DaXoa' && !(perm === 'chu' && (action === 'game.delete' || action === 'game.view')))
    throw new AppError('ERR-GEN-404');
  if (u.role === 'admin' && perm === null && !READ_ACTIONS.has(action)) throw new AppError('ERR-WEB-04');
  if (!can(u.role, perm, action, game.status)) throw new AppError('ERR-WEB-04');
  return { game, perm };
}
