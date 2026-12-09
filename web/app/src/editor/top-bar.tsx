// Thanh trên không gian làm việc (SCR-WEB-05/06; MOD-WEB-23 top-bar): trạng thái lưu, hoàn tác/làm lại (Ctrl+Z/Y),
// khoá sửa "đang được sửa bởi X" + cướp khoá (chủ), nút Build kèm số thay đổi chờ (FR-WEB-17 MSG-WEB-02). T-0084.
import { useEffect } from 'react';

import { api } from '../api.js';
import { useEditorCtx } from './use-editor.js';

const SAVE_TEXT = {
  saved: 'Đã lưu',
  pending: 'Chờ lưu…',
  saving: 'Đang lưu…',
  error: 'Lỗi lưu',
  conflict: 'Xung đột',
  readonly: 'Chỉ xem',
} as const;

export function EditorTopBar({ onBuilt }: { onBuilt?: () => void }) {
  const { core, s, lock, isOwner, takeover, notice, gameId, canEdit } = useEditorCtx();
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement).closest('input,textarea,select')) return;
      if (e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        core.undoOnce();
      }
      if (e.key === 'y' || (e.key === 'z' && e.shiftKey)) {
        e.preventDefault();
        core.redoOnce();
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [core]);
  const build = async () => {
    await core.flush();
    await api('POST', `/api/games/${encodeURIComponent(gameId)}/jobs`, { type: 'build', tier: 'vua' });
    onBuilt?.();
  };
  const other = lock?.held && !lock.mine;
  return (
    <div className="editor-top" role="toolbar" aria-label="Thanh biên tập">
      <span className={`save ${s.saveState}`} aria-live="polite">
        {SAVE_TEXT[s.saveState]} · v{s.version}
      </span>
      <button
        className="ghost"
        disabled={s.readonly || s.undo.length === 0}
        onClick={() => core.undoOnce()}
        title="Hoàn tác (Ctrl+Z)"
      >
        ↶ Hoàn tác
      </button>
      <button
        className="ghost"
        disabled={s.readonly || s.redo.length === 0}
        onClick={() => core.redoOnce()}
        title="Làm lại (Ctrl+Y)"
      >
        ↷ Làm lại
      </button>
      {canEdit && (
        <button
          disabled={s.readonly || s.needsBuild.length === 0}
          onClick={() => void build()}
          title="Các thay đổi cần build lại"
        >
          Build ({s.needsBuild.length})
        </button>
      )}
      {other && (
        <span className="lock-banner" role="status">
          Đang được sửa bởi {lock?.holder?.name}. Bạn đang ở chế độ xem.
          {isOwner && (
            <button className="ghost" onClick={() => void takeover()}>
              Lấy quyền sửa
            </button>
          )}
        </span>
      )}
      {s.error && <span className="alert">{s.error}</span>}
      {s.warnings.map((w) => (
        <span key={w.id} className={w.level === 'fail' ? 'alert' : 'warn'}>
          {w.id === 'placedObjects' ? 'Vật đặt' : 'Số nhân vật'} vượt ngân sách tier Vừa ({w.value}/{w.limit})
        </span>
      ))}
      {notice && <span className="warn">{notice}</span>}
    </div>
  );
}
