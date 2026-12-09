// Khai báo route (IF-WEB-06; PSC-WEB-02): mỗi route bắt buộc có config.action, gameParam khi kiểm quyền theo game.
import type { Action, GamePerm, SysRole } from '@gamestudio/web-shared';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: SysRole;
  sessionHash: string;
}

export interface GameRow {
  id: string;
  name: string;
  ownerId: string;
  status: 'DangLam' | 'LuuTru' | 'DaXoa';
  currentVersion: number;
  deletedAt: Date | null;
  updatedAt: Date;
}

export type RouteAction = Action | 'public' | 'authenticated';

declare module 'fastify' {
  interface FastifyContextConfig {
    action?: RouteAction;
    /** Tên tham số đường dẫn chứa id game (vd 'id'). */
    gameParam?: string;
    /** Nhóm giới hạn tần suất (PSC-WEB-12). */
    rate?: 'read' | 'write' | 'public';
  }
  interface FastifyRequest {
    user?: SessionUser | undefined;
    game?: GameRow | undefined;
    perm?: GamePerm | null | undefined;
  }
}
