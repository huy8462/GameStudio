// SSE (IF-WEB-02): nghe sự kiện của game + kênh người dùng; EventSource tự nối lại, gửi Last-Event-ID. T-0080.
import { useEffect } from 'react';

export type GsEvent = { type: string; data: Record<string, unknown> };

const TYPES = [
  'job.created',
  'job.started',
  'job.progress',
  'job.done',
  'job.retry',
  'data.version',
  'status.changed',
  'notification',
  'lock.changed',
  'proposal.created',
  'asset.pending',
  'asset.reviewed',
  'publication.changed',
  'members.changed',
];

export function useEvents(gameId: string | null, on: (e: GsEvent) => void): void {
  useEffect(() => {
    const url = gameId ? `/api/events?game=${encodeURIComponent(gameId)}` : '/api/events';
    const es = new EventSource(url, { withCredentials: true });
    const h = (ev: MessageEvent<string>) => {
      try {
        on({ type: ev.type, data: JSON.parse(ev.data) as Record<string, unknown> });
      } catch {
        /* bỏ sự kiện hỏng */
      }
    };
    for (const t of TYPES) es.addEventListener(t, h as EventListener);
    return () => es.close();
  }, [gameId]);
}
