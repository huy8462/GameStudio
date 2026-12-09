// Ma trận quyền (FR-WEB-04, SRS-08 §3.1–3.2; TC ma trận quyền mức hàm, FR-WEB-05).
import { describe, expect, it } from 'vitest';

import { AppError, formatMessage } from './errors.js';
import { can, GAME_ACTIONS, type GamePerm, type SysRole } from './permissions.js';

describe('can() theo SRS-08 §3.2', () => {
  const rows: [GamePerm, string, boolean][] = [
    ['xem', 'game.view', true],
    ['xem', 'game.edit', false],
    ['xem', 'job.create', false],
    ['sua', 'game.edit', true],
    ['sua', 'game.brief_confirm', true],
    ['sua', 'game.publish', false],
    ['sua', 'link.manage', false],
    ['sua', 'game.share', false],
    ['sua', 'game.duplicate', true],
    ['sua', 'game.delete', false],
    ['sua', 'link.retarget', false],
    ['chu', 'game.publish', true],
    ['chu', 'game.share', true],
    ['chu', 'link.retarget', true],
  ];
  it.each(rows)('creator + %s → %s = %s', (perm, a, ok) => {
    expect(can('creator', perm, a as never)).toBe(ok);
  });

  it('chủ có mọi hành động theo game', () => {
    for (const a of GAME_ACTIONS) expect(can('creator', 'chu', a)).toBe(true);
  });

  it('Quản trị không là thành viên: chỉ đọc (SRS-08 §3.1)', () => {
    expect(can('admin', null, 'game.view')).toBe(true);
    expect(can('admin', null, 'game.edit')).toBe(false);
    expect(can('creator', null, 'game.view')).toBe(false);
  });

  it('Người xem hệ thống chỉ đọc dù được cấp sửa; không tạo game', () => {
    expect(can('viewer', 'sua', 'game.edit')).toBe(false);
    expect(can('viewer', 'sua', 'game.view')).toBe(true);
    expect(can('viewer', null, 'game.create')).toBe(false);
    expect(can('viewer', 'chu', 'game.duplicate')).toBe(false);
  });

  it('hành động hệ thống', () => {
    const roles: SysRole[] = ['admin', 'creator', 'viewer'];
    expect(roles.map((r) => can(r, null, 'game.create'))).toEqual([true, true, false]);
    expect(roles.map((r) => can(r, null, 'admin.users'))).toEqual([true, false, false]);
  });

  it('trạng thái game: lưu trữ chỉ đọc + bỏ lưu trữ; thùng rác chỉ xem/xoá', () => {
    expect(can('creator', 'chu', 'game.edit', 'LuuTru')).toBe(false);
    expect(can('creator', 'chu', 'game.archive', 'LuuTru')).toBe(true);
    expect(can('creator', 'chu', 'game.view', 'DaXoa')).toBe(true);
    expect(can('creator', 'chu', 'game.delete', 'DaXoa')).toBe(true);
    expect(can('creator', 'chu', 'game.archive', 'DaXoa')).toBe(false);
  });
});

describe('errors', () => {
  it('định dạng tham số, http theo bảng', () => {
    expect(formatMessage('ERR-WEB-05', { loai: 'job' })).toBe('Đã hết hạn mức job. Liên hệ quản trị để nâng.');
    const e = new AppError('ERR-WEB-04');
    expect(e.http).toBe(403);
  });
});
