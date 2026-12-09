// Gắn lõi editor (web-shared EditorCore) vào SPA (MOD-WEB-21): khoá sửa có nhịp 60 s, chế độ xem khi người khác giữ
// (AC-08-04), cướp khoá (chủ), SSE data.version/lock.changed, lưu khi đóng tab (FR-WEB-24, 26, 27; SEQ-WEB-02, 05). T-0084.
import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { EditorCore, fileOfPtr, type CoreState, type LockStateView, type SaveResult } from '@gamestudio/web-shared';

import { api, type ApiFailure } from '../api.js';
import { RUNTIME_FILE, type EditorBridge } from '../preview/editor-bridge.js';
import { useEvents } from '../sse.js';

export interface EditorCtx {
  gameId: string;
  core: EditorCore;
  s: CoreState;
  lock: LockStateView | null;
  canEdit: boolean;
  isOwner: boolean;
  me: string;
  bridge: EditorBridge | null;
  setBridge(b: EditorBridge | null): void;
  takeover(): Promise<void>;
  notice: string;
}

export const EditorContext = createContext<EditorCtx | null>(null);

export function useEditorCtx(): EditorCtx {
  const c = useContext(EditorContext);
  if (!c) throw new Error('thiếu EditorContext');
  return c;
}

const base = (id: string) => `/api/games/${encodeURIComponent(id)}`;

export function useEditor(
  gameId: string,
  init: { version: number; data: Record<string, unknown> },
  perm: string | null,
  me: string,
): EditorCtx {
  const canEdit = perm === 'chu' || perm === 'sua';
  const [lock, setLock] = useState<LockStateView | null>(null);
  const [bridge, setBridge] = useState<EditorBridge | null>(null);
  const [notice, setNotice] = useState('');
  const bridgeRef = useRef<EditorBridge | null>(null);
  bridgeRef.current = bridge;
  const core = useMemo(
    () =>
      new EditorCore(
        {
          save: async (baseVersion, patch, summary) => {
            try {
              return await api<SaveResult>('PATCH', `${base(gameId)}/data`, { baseVersion, patch, summary });
            } catch (e) {
              const f = e as ApiFailure;
              throw Object.assign(new Error(f.message), { status: f.status });
            }
          },
          load: () => api<{ version: number; data: Record<string, unknown> }>('GET', `${base(gameId)}/data`),
          setTimer: (fn, ms) => window.setTimeout(fn, ms),
          clearTimer: (h) => window.clearTimeout(h as number),
          now: () => Date.now(),
        },
        { ...init, readonly: !canEdit },
      ),
    [gameId],
  );
  core.onRuntimePatch = (ops) => {
    const files: Record<string, unknown> = {};
    for (const op of ops) {
      const f = fileOfPtr(op.path);
      if (RUNTIME_FILE.test(f)) files[f] = core.s.doc[f];
    }
    bridgeRef.current?.applyRuntimeFiles(files);
  };
  const s = useSyncExternalStore(
    (fn) => core.subscribe(fn),
    () => core.s,
  );

  const refreshLock = async (tryAcquire: boolean) => {
    if (!canEdit) return setLock(await api<LockStateView>('GET', `${base(gameId)}/lock`));
    try {
      const l = await api<LockStateView>(tryAcquire ? 'PUT' : 'GET', `${base(gameId)}/lock`);
      setLock(l);
      core.setReadonly(!(l.mine || (!l.held && tryAcquire)));
    } catch (e) {
      if ((e as ApiFailure).status !== 423) throw e;
      const l = await api<LockStateView>('GET', `${base(gameId)}/lock`);
      setLock(l);
      core.setReadonly(true);
    }
  };

  useEffect(() => {
    void refreshLock(true).catch((e: Error) => setNotice(e.message));
    const hb = window.setInterval(() => {
      if (core.s.readonly) return void refreshLock(true).catch(() => undefined);
      void api<LockStateView>('POST', `${base(gameId)}/lock/heartbeat`).then(setLock, () => undefined);
    }, 60_000);
    const bye = () => {
      void core.flush();
      if (canEdit)
        void fetch(`${base(gameId)}/lock`, { method: 'DELETE', credentials: 'same-origin', keepalive: true });
    };
    window.addEventListener('beforeunload', bye);
    return () => {
      window.clearInterval(hb);
      window.removeEventListener('beforeunload', bye);
      bye();
    };
  }, [gameId]);

  useEvents(gameId, (e) => {
    if (e.type === 'data.version') void core.onServerVersion(e.data as never, me);
    if (
      e.type === 'job.done' &&
      (e.data as { type?: string; status?: string }).type === 'build' &&
      e.data['status'] === 'Xong'
    )
      core.clearNeedsBuild();
    if (e.type === 'lock.changed') {
      const by = (e.data as { userId?: string | null }).userId;
      if (by && by !== me && !core.s.readonly) {
        // SEQ-WEB-05: còn 10 s ân hạn → gửi nốt thay đổi rồi chuyển chế độ xem (MSG-WEB-04).
        void core.flush().finally(() => {
          core.setReadonly(true);
          setNotice('Chủ game đã lấy quyền sửa. Thay đổi của bạn đã được lưu thành mốc; bạn đang ở chế độ xem.');
          void refreshLock(false);
        });
      } else void refreshLock(false).catch(() => undefined);
    }
  });

  const takeover = async () => {
    const l = await api<LockStateView>('POST', `${base(gameId)}/lock/takeover`);
    setLock(l);
    core.setReadonly(false);
    setNotice('');
  };

  return { gameId, core, s, lock, canEdit, isOwner: perm === 'chu', me, bridge, setBridge, takeover, notice };
}
