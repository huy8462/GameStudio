// SCR-WEB-04 Tạo game từ mô tả (UC-WEB-03, FR-WEB-11; SRS-01 qua web; CR-13): mỗi lần máy chủ trả `pending`,
// trình duyệt chạy yêu cầu trên cầu nối cục bộ rồi gửi kết quả về; câu hỏi làm rõ; brief hiển thị dạng văn bản.
import { useEffect, useState } from 'react';

import type { ApiError, ChatMessage, IntakeStepView, Page, RelayRequest } from '@gamestudio/web-shared';

import { api, ApiFailure } from '../api.js';
import { runOnBridge } from '../bridge.js';
import { BridgeBadge } from './bridge-panel.js';

const TASK_LABEL: Record<string, string> = {
  analyze: 'Đang đọc mô tả',
  clarify: 'Đang soạn câu hỏi',
  brief: 'Đang viết brief',
  repair: 'Đang sửa brief',
};

function readFile(f: File): Promise<{ name: string; mime: string; base64: string }> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () =>
      res({
        name: f.name.replace(/[^\w.-]/g, '_').slice(0, 80),
        mime: f.type,
        base64: String(r.result).split(',')[1] ?? '',
      });
    r.onerror = () => rej(new Error('Không đọc được ảnh'));
    r.readAsDataURL(f);
  });
}

export function CreatePage({ sessionId }: { sessionId?: string | undefined }) {
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [view, setView] = useState<IntakeStepView | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const loadChat = (sid: string) =>
    api<Page<ChatMessage>>('GET', `/api/intake/${sid}/chat`).then(
      (p) => setChat([...p.items].reverse()),
      () => undefined,
    );

  useEffect(() => {
    if (sessionId)
      api<IntakeStepView>('GET', `/api/intake/${sessionId}`).then(
        (v) => (setView(v), void loadChat(sessionId)),
        (e: Error) => setMsg(e.message),
      );
  }, [sessionId]);

  /** Chạy vòng: pending → cầu nối → gửi kết quả, tới khi máy chủ dừng ở câu hỏi/brief/lỗi. */
  async function drive(v: IntakeStepView): Promise<void> {
    let cur = v;
    let retries = 0;
    setView(cur);
    while (cur.status === 'ChoCauNoi' && cur.pending) {
      const p: RelayRequest = cur.pending;
      setBusy(`${TASK_LABEL[p.task] ?? p.task} trên máy của bạn…`);
      const res = await runOnBridge(p);
      try {
        cur = await api<IntakeStepView>('POST', `/api/intake/${cur.sessionId}/relay`, res);
      } catch (e) {
        const pend =
          e instanceof ApiFailure && e.code === 'ERR-BRG-03'
            ? (e.params?.['pending'] as RelayRequest | undefined)
            : undefined;
        if (!pend || retries++ >= 1) throw e;
        setMsg('Kết quả chưa đúng định dạng, đang thử lại một lần.');
        cur = { ...cur, pending: pend };
      }
      setView(cur);
    }
    setBusy('');
    await loadChat(cur.sessionId);
    if (cur.status === 'Loi') setMsg(cur.error?.message ?? 'Lỗi tiếp nhận');
  }

  const run = async (f: () => Promise<IntakeStepView>) => {
    setMsg('');
    try {
      await drive(await f());
    } catch (e) {
      setBusy('');
      setMsg((e as Error).message ?? (e as ApiError).error?.message);
    }
  };

  const start = () =>
    run(async () => {
      const images = await Promise.all(files.slice(0, 5).map(readFile));
      const v = await api<IntakeStepView>('POST', '/api/intake', { text, images });
      history.replaceState(null, '', `#/tao/${v.sessionId}`);
      return v;
    });
  const resume = () => view && run(() => api<IntakeStepView>('GET', `/api/intake/${view.sessionId}`));
  const sendAnswers = (useDefaults: boolean) =>
    view && run(() => api<IntakeStepView>('POST', `/api/intake/${view.sessionId}/answers`, { answers, useDefaults }));
  const doConfirm = async () => {
    if (!view) return;
    try {
      const r = await api<{ gameId: string }>('POST', `/api/intake/${view.sessionId}/confirm`, {});
      location.hash = `#/game/${encodeURIComponent(r.gameId)}`;
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <section className="cols">
      <div className="card">
        <div className="row between">
          <h2>Tạo game mới</h2>
          <BridgeBadge />
        </div>
        {!view && (
          <>
            <label htmlFor="mo-ta">Mô tả game của bạn (thể loại, bối cảnh, phong cách, nhân vật…)</label>
            <textarea id="mo-ta" rows={8} maxLength={8000} value={text} onChange={(e) => setText(e.target.value)} />
            <label htmlFor="anh">Ảnh tham khảo (tối đa 5, png/jpg/webp ≤ 10 MB)</label>
            <input
              id="anh"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              onChange={(e) => setFiles([...(e.target.files ?? [])])}
            />
            <button disabled={!text.trim() || !!busy} onClick={() => void start()}>
              Gửi mô tả
            </button>
          </>
        )}
        {busy && <p aria-live="polite">{busy}</p>}
        {msg && <p className="alert">{msg}</p>}
        {view?.status === 'ChoCauNoi' && !busy && <button onClick={() => void resume()}>Tiếp tục trên cầu nối</button>}
        {view?.status === 'ChoTraLoi' && (
          <div>
            <h3>Cần làm rõ</h3>
            {view.questions?.map((q) => (
              <fieldset key={q.id}>
                <legend>
                  {q.text} {q.required && <span className="warn">(bắt buộc)</span>}
                </legend>
                {q.choices?.map((c) => (
                  <label key={c.id} className="choice">
                    <input
                      type="radio"
                      name={q.id}
                      checked={answers[q.id] === c.id}
                      onChange={() => setAnswers({ ...answers, [q.id]: c.id })}
                    />
                    {c.label}
                  </label>
                ))}
              </fieldset>
            ))}
            <div className="row">
              <button disabled={!!busy} onClick={() => void sendAnswers(false)}>
                Gửi trả lời
              </button>
              <button className="ghost" disabled={!!busy} onClick={() => void sendAnswers(true)}>
                Dùng mặc định cho câu còn lại
              </button>
            </div>
          </div>
        )}
        {view?.status === 'ChoXacNhan' && (
          <div>
            <h3>Brief</h3>
            <pre className="brief">{view.briefMd}</pre>
            <button onClick={() => void doConfirm()}>Xác nhận và tạo game</button>
          </div>
        )}
      </div>
      <aside className="card chat">
        <h3>Trò chuyện</h3>
        {chat.map((m) => (
          <p key={m.id} className={`msg ${m.kind}`}>
            {m.body}
          </p>
        ))}
      </aside>
    </section>
  );
}
