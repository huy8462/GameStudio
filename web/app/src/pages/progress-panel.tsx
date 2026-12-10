// SCR-WEB-19 Tiến độ (FR-WEB-61, 63, 68; FR-INT-34; UIUX-02 §3.7): 8 giai đoạn, nút "Việc tiếp theo", việc còn treo,
// "Build phần thay đổi" (dryRun → xác nhận → stale), Nâng cấp (job upgrade → chấp nhận/bỏ). T-0080.
import { useEffect, useState } from 'react';

import type { DryRunRes } from '@gamestudio/web-shared';

import { api } from '../api.js';
import { useEvents } from '../sse.js';
import { fmtS } from './jobs-panel.js';

const STAGES = [
  ['TaoMoi', 'Tạo mới'],
  ['ChoXacNhanBrief', 'Xác nhận brief'],
  ['ChoDuyetStyle', 'Duyệt style'],
  ['ChuaBuild', 'Build lần đầu'],
  ['CanBuild', 'Build lại'],
  ['ChuaQA', 'QA'],
  ['SanSangXuatBan', 'Sẵn sàng xuất bản'],
  ['DaXuatBan', 'Đã xuất bản'],
] as const;

interface Report {
  stage: string;
  dataVersion: number;
  flags: {
    jobLoi: number;
    canNangCap: boolean;
    thayDoiChuaXuatBan: number;
    deXuatChoDuyet: number;
    assetChoDuyet: number;
  };
  zones: { id: string; built: boolean; staleSteps: string[]; qa: string }[];
  next: { action: string; label: string };
}

export function ProgressPanel({
  gameId,
  canBuild,
  onSummary,
}: {
  gameId: string;
  canBuild: boolean;
  onSummary?: (s: string[]) => void;
}) {
  const [r, setR] = useState<Report | null>(null);
  const [dry, setDry] = useState<DryRunRes | null>(null);
  const [upJob, setUpJob] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const base = `/api/games/${encodeURIComponent(gameId)}`;
  const load = () =>
    api<{ report: Report; summary: string[] }>('GET', `${base}/status`).then(
      (s) => {
        setR(s.report);
        onSummary?.(s.summary);
      },
      (e: Error) => setMsg(e.message),
    );
  useEffect(() => void load(), [gameId]);
  useEvents(gameId, (e) => {
    if (e.type === 'status.changed' || e.type === 'job.done' || e.type === 'data.version') void load();
  });
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setMsg('');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const idx = STAGES.findIndex(([s]) => s === r?.stage);
  const stale = r?.zones.some((z) => z.staleSteps.length > 0 || !z.built) ?? false;
  return (
    <div>
      <ol className="stagebar">
        {STAGES.map(([s, label], i) => (
          <li key={s} className={i < idx ? 'xong' : i === idx ? 'dang' : 'chua'}>
            {label}
          </li>
        ))}
      </ol>
      {r && (
        <p>
          <b>Việc tiếp theo:</b> {r.next.label}
        </p>
      )}
      {msg && <p className="alert">{msg}</p>}
      <ul className="pending">
        {r && r.flags.jobLoi > 0 && <li>{r.flags.jobLoi} job lỗi (mở tab Job để Thử lại)</li>}
        {r && r.flags.thayDoiChuaXuatBan > 0 && <li>Có thay đổi chưa xuất bản</li>}
        {r?.zones.map((z) =>
          z.staleSteps.length > 0 ? (
            <li key={z.id}>
              Zone {z.id} cần build: {z.staleSteps.join(', ')}
            </li>
          ) : null,
        )}
        {r?.flags.canNangCap && <li>Cần nâng cấp engine/schema</li>}
      </ul>
      {canBuild && <ReverseBrief base={base} />}
      {canBuild && (
        <div className="row">
          <button
            disabled={!stale}
            title={stale ? '' : 'Đã build đủ'}
            onClick={() =>
              void run(async () =>
                setDry(await api<DryRunRes>('POST', `${base}/jobs`, { type: 'build', dryRun: true })),
              )
            }
          >
            {stale ? 'Build phần thay đổi' : 'Đã build đủ'}
          </button>
          {r?.flags.canNangCap && (
            <button
              className="ghost"
              onClick={() =>
                void run(async () => setUpJob((await api<{ jobId: string }>('POST', `${base}/upgrade`)).jobId))
              }
            >
              Nâng cấp
            </button>
          )}
        </div>
      )}
      {dry && (
        <div className="dialog" role="dialog" aria-label="Xác nhận build phần thay đổi">
          <p>
            {dry.steps.length} bước, ước lượng {fmtS(dry.estimateMinutes * 60)}:
          </p>
          <ul>
            {dry.steps.slice(0, 30).map((s) => (
              <li key={`${s.step}@${s.zone ?? '-'}`}>
                {s.step}
                {s.zone ? `@${s.zone}` : ''} ({s.reason})
              </li>
            ))}
          </ul>
          <div className="row">
            <button
              onClick={() =>
                void run(async () => (await api('POST', `${base}/jobs`, { type: 'build', stale: true }), setDry(null)))
              }
            >
              Chạy
            </button>
            <button className="ghost" onClick={() => setDry(null)}>
              Thôi
            </button>
          </div>
        </div>
      )}
      {upJob && (
        <div className="dialog" role="dialog" aria-label="Ứng viên nâng cấp">
          <p>Job nâng cấp {upJob} đang chạy. Khi xong, xem báo cáo rồi chấp nhận để tạo phiên bản mới.</p>
          <div className="row">
            <button
              onClick={() =>
                void run(async () => (await api('POST', `${base}/upgrade/${upJob}/accept`), setUpJob(null)))
              }
            >
              Chấp nhận
            </button>
            <button
              className="ghost"
              onClick={() =>
                void run(async () => (await api('POST', `${base}/upgrade/${upJob}/reject`), setUpJob(null)))
              }
            >
              Bỏ
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** FR-WEB-67 / FR-INT-32 (W4, T-0092): game nhập chưa có brief → suy brief nháp qua cầu nối, xác nhận ở trang Tạo game. */
function ReverseBrief({ base }: { base: string }) {
  const [st, setSt] = useState('');
  useEffect(() => {
    api<{ status: string }>('GET', `${base}/brief/state`).then(
      (r) => setSt(r.status),
      () => undefined,
    );
  }, [base]);
  if (st !== 'ChuaCo') return null;
  return (
    <p className="alert">
      Game chưa có brief: build bị chặn đến khi xác nhận.{' '}
      <button
        onClick={() =>
          void api<{ sessionId: string }>('POST', `${base}/brief/reverse`).then(
            (r) => (location.hash = `#/tao/${r.sessionId}`),
          )
        }
      >
        Suy brief nháp
      </button>
    </p>
  );
}
