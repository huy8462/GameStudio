// Ma trận quyền Web Studio (MOD-WEB-03, SCH-WEB-10; SRS-08 §3.1, §3.2; FR-WEB-04, FR-WEB-05; PSC-WEB-02).
// Backend kiểm từng yêu cầu bằng can(); giao diện chỉ dùng để ẩn nút.

export type SysRole = 'admin' | 'creator' | 'viewer';
export type GamePerm = 'chu' | 'sua' | 'xem';
export type GameStatus = 'DangLam' | 'LuuTru' | 'DaXoa';

export const GAME_ACTIONS = [
  'game.view',
  'game.play_preview',
  'game.status',
  'game.edit',
  'game.brief_confirm',
  'game.style_approve',
  'asset.review',
  'job.create',
  'job.cancel',
  'baseline.accept',
  'game.build_stale',
  'game.upgrade',
  'game.import_into',
  'game.duplicate',
  'game.publish',
  'link.manage',
  'link.retarget',
  'game.share',
  'game.archive',
  'game.delete',
  'game.export',
  'lock.takeover',
] as const;
export type GameAction = (typeof GAME_ACTIONS)[number];

export const SYSTEM_ACTIONS = [
  'game.create',
  'game.import',
  'admin.users',
  'admin.quotas',
  'admin.usage',
  'admin.config',
  'admin.overview',
  'admin.jobs',
  'admin.audit',
  'admin.moderation',
  'admin.announce',
] as const;
export type SystemAction = (typeof SYSTEM_ACTIONS)[number];
export type Action = GameAction | SystemAction;

/** Hành động chỉ đọc: Quản trị không phải thành viên chỉ được những hành động này trên game (SRS-08 §3.1). */
export const READ_ACTIONS: ReadonlySet<Action> = new Set<Action>(['game.view', 'game.play_preview', 'game.status']);

const XEM: readonly GameAction[] = ['game.view', 'game.play_preview', 'game.status'];
const SUA: readonly GameAction[] = [
  ...XEM,
  'game.edit',
  'game.brief_confirm',
  'game.style_approve',
  'asset.review',
  'job.create',
  'job.cancel',
  'baseline.accept',
  'game.build_stale',
  'game.upgrade',
  'game.import_into',
  'game.duplicate',
];
const CHU: readonly GameAction[] = [...GAME_ACTIONS];

export const GAME_MATRIX: Readonly<Record<GamePerm, ReadonlySet<GameAction>>> = {
  chu: new Set(CHU),
  sua: new Set(SUA),
  xem: new Set(XEM),
};

export const SYSTEM_MATRIX: Readonly<Record<SysRole, ReadonlySet<SystemAction>>> = {
  admin: new Set(SYSTEM_ACTIONS),
  creator: new Set<SystemAction>(['game.create', 'game.import']),
  viewer: new Set<SystemAction>(),
};

/** Game lưu trữ: chỉ đọc + bỏ lưu trữ, nhân bản, xuất gói, xoá. Thùng rác: chỉ xem và khôi phục/xoá (chủ). */
const ARCHIVED_OK: ReadonlySet<Action> = new Set<Action>([
  ...READ_ACTIONS,
  'game.archive',
  'game.duplicate',
  'game.export',
  'game.delete',
]);
const DELETED_OK: ReadonlySet<Action> = new Set<Action>(['game.view', 'game.delete']);

export function isGameAction(a: Action): a is GameAction {
  return (GAME_ACTIONS as readonly string[]).includes(a);
}

/**
 * Quyền hiệu lực (PSC-WEB-02). `perm` là quyền theo game của người gọi (null khi không là thành viên).
 * Người xem hệ thống chỉ đọc dù được cấp quyền cao hơn; hành động tạo game mới (nhân bản) cần cả `game.create`.
 */
export function can(role: SysRole, perm: GamePerm | null, a: Action, status?: GameStatus): boolean {
  if (!isGameAction(a)) return SYSTEM_MATRIX[role].has(a);
  if (status === 'DaXoa' && !DELETED_OK.has(a)) return false;
  if (status === 'LuuTru' && !ARCHIVED_OK.has(a)) return false;
  if (perm === null) return role === 'admin' && READ_ACTIONS.has(a);
  if (role === 'viewer' && !READ_ACTIONS.has(a)) return false;
  if (a === 'game.duplicate' && !SYSTEM_MATRIX[role].has('game.create')) return false;
  return GAME_MATRIX[perm].has(a);
}
