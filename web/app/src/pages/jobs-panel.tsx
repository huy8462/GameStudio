// Thẻ job (FR-WEB-14; WF-WEB-05): trạng thái từng bước (chờ, đang chạy %, xong, lỗi), thời gian còn lại ước lượng, báo cáo;
// huỷ (FR-WEB-40). Cập nhật qua SSE job.*. T-0080.
import { useEffect, useState } from 'react';

import type { JobView } from '@gamestudio/web-shared';

import { api } from '../api.js';
import { useEvents } from '../sse.js';

const STATUS: Record<string, string> = { Cho: 'Chờ', DangChay: 'Đang chạy', Xong: 'Xong', Loi: 'Lỗi', DaHuy: 'Đã huỷ' };
const STEP: Record<string, string> = { cho: 'chờ', chay: 'đang chạy', xong: 'xong', loi: 'lỗi', cache: 'từ cache' };

export const fmtS = (s: number): string =>
  s >= 3600 ? `${Math.round(s / 360) / 10} giờ` : s >= 60 ? `${Math.round(s / 60)} phút` : `${Math.round(s)} giây`;

export function JobCard({ j, onCancel }: { j: JobView; onCancel?: () => void }) {
  const [reports, setReports] = useState<{ step: string; report: unknown }[] | null>(null);
  const pct = j.progress.pct ?? 0;
  const elapsed = j.startedAt ? (Date.now() - Date.parse(j.startedAt)) / 1000 : 0;
  const eta = j.status === 'DangChay' && pct > 0 ? Math.max(0, (elapsed * (100 - pct)) / pct) : j.estimateS;
  return (
    <div className={`job ${j.status}`}>
      <div className="row between">
        <b>
          {j.type}
          {j.params.zone ? ` · ${j.params.zone}` : ''}
          {j.params.stale ? ' · phần thay đổi' : ''}
        </b>
        <span>{STATUS[j.status] ?? j.status}</span>
      </div>
      {(j.status === 'DangChay' || j.status === 'Cho') && (
        <>
          <progress max={100} value={pct} aria-label="Tiến độ job" />
          <span className="muted">
            {pct}% · còn khoảng {fmtS(eta)}
            {j.attempt > 0 ? ` · thử lại lần ${j.attempt}` : ''}
          </span>
        </>
      )}
      {j.progress.steps && (
        <ul className="steps">
          {j.progress.steps.map((s) => (
            <li key={`${s.step}@${s.zone ?? '-'}`}>
              {s.step}
              {s.zone ? `@${s.zone}` : ''}: {STEP[s.state] ?? s.state} {s.state === 'chay' ? `${s.pct}%` : ''}
            </li>
          ))}
        </ul>
      )}
      {j.error && <pre className="alert">{j.error}</pre>}
      <div className="row">
        {(j.status === 'Cho' || j.status === 'DangChay') && onCancel && (
          <button className="ghost" onClick={onCancel}>
            Huỷ
          </button>
        )}
        {(j.status === 'Xong' || j.status === 'Loi') && (
          <button
            className="ghost"
            onClick={() => void api<typeof reports>('GET', `/api/jobs/${j.id}/reports`).then(setReports)}
          >
            Báo cáo
          </button>
        )}
      </div>
      {reports && <pre className="report">{JSON.stringify(reports, null, 2).slice(0, 4000)}</pre>}
    </div>
  );
}

export function JobsPanel({ gameId }: { gameId: string }) {
  const [jobs, setJobs] = useState<JobView[]>([]);
  const [msg, setMsg] = useState('');
  const base = `/api/games/${encodeURIComponent(gameId)}`;
  const load = () => api<JobView[]>('GET', `${base}/jobs`).then(setJobs, (e: Error) => setMsg(e.message));
  useEffect(() => void load(), [gameId]);
  useEvents(gameId, (e) => {
    if (e.type.startsWith('job.')) void load();
  });
  const create = async (body: object) => {
    try {
      const r = await api<JobView & { warning?: string }>('POST', `${base}/jobs`, body);
      setMsg(r.warning ? 'Máy build đang bảo trì, job sẽ chạy khi sẵn sàng.' : '');
      void load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <div>
      <div className="row">
        <button onClick={() => void create({ type: 'build', tier: 'vua' })}>Build</button>
        <button className="ghost" onClick={() => void create({ type: 'qa', tier: 'vua' })}>
          QA
        </button>
        <button className="ghost" onClick={() => void create({ type: 'bake' })}>
          Bake ánh sáng
        </button>
      </div>
      {msg && <p className="alert">{msg}</p>}
      {jobs.length === 0 && <p className="muted">Chưa có job nào.</p>}
      {jobs.map((j) => (
        <JobCard key={j.id} j={j} onCancel={() => void api('POST', `/api/jobs/${j.id}/cancel`).then(load)} />
      ))}
    </div>
  );
}
