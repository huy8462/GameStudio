// EditorBridge phía SPA (IF-WEB-05; TSD-08 §3.4; FR-WEB-16, 18, 20). T-0079.
// Khung xem trước là iframe cùng nguồn chạy trang player (/engine/<semver>/index.html, cùng engineVersion với bản xuất bản).
// Lệnh sống qua unityInstance.SendMessage('GameStudio', …): SetTimeOfDay, StatsStream. Đổi zone/tier/góc QA nạp lại khung
// với tham số (?zone=, ?tier=, ?view=) vì player W2 chỉ Boot một lần mỗi trang (CR-14; Boot lại khi có bản mới: W3).
import type { TierId } from '@gamestudio/web-shared';

export type CameraMode = 'player' | 'qa';

export interface PreviewState {
  manifestUrl: string;
  zone?: string | undefined;
  tier: TierId | 'auto';
  camera: CameraMode;
  /** Tư thế góc QA "x,y,z,yaw,pitch" (DDD-04 ViewPose). */
  view?: string;
  tod?: string;
}

export interface LiveStats {
  fps: number;
  drawCalls: number;
  tris: number;
  memMB: number;
}

interface UnityLike {
  SendMessage(obj: string, method: string, arg?: string | number): void;
}

const POSE = /^-?\d+(\.\d+)?(,-?\d+(\.\d+)?){4}$/;

/** URL trang player cho trạng thái xem trước (chỉ tham số đã biết, mã hoá đúng). */
export function playerUrl(playerPage: string, s: PreviewState): string {
  const q = new URLSearchParams({ manifest: s.manifestUrl, mode: 'preview', autoplay: '1', nosave: '1' });
  if (s.zone) q.set('zone', s.zone);
  if (s.tier !== 'auto') q.set('tier', s.tier);
  if (s.camera === 'qa' && s.view && POSE.test(s.view)) q.set('view', s.view);
  if (s.tod) q.set('tod', s.tod);
  return `${playerPage}?${q.toString()}`;
}

export class EditorBridge {
  constructor(private readonly frame: HTMLIFrameElement) {}

  private unity(): UnityLike | null {
    const w = this.frame.contentWindow as (Window & { __gsUnity?: UnityLike }) | null;
    return w?.__gsUnity ?? null;
  }

  get ready(): boolean {
    return this.unity() !== null;
  }

  setTimeOfDay(id: string): void {
    this.unity()?.SendMessage('GameStudio', 'SetTimeOfDay', id);
  }

  /** Bật số đo sống (gs:stats) mỗi `ms`; 0 tắt. */
  stats(ms: number): void {
    this.unity()?.SendMessage('GameStudio', 'StatsStream', String(ms));
  }

  /** Nghe sự kiện gs:* của player trong iframe; trả hàm huỷ. */
  on(kind: 'stats' | 'state' | 'perf', fn: (detail: unknown) => void): () => void {
    const w = this.frame.contentWindow;
    if (!w) return () => undefined;
    const h = (e: Event) => fn((e as CustomEvent).detail);
    w.addEventListener(`gs:${kind}`, h);
    return () => w.removeEventListener(`gs:${kind}`, h);
  }
}

/** So số đo với ngân sách tier (FR-WEB-20): trả các chỉ số vượt để tô đỏ. */
export function overBudget(
  s: LiveStats,
  b: {
    drawCalls?: number | undefined;
    tris?: number | undefined;
    memMB?: number | undefined;
    fps?: number | undefined;
  },
): string[] {
  const over: string[] = [];
  if (b.drawCalls !== undefined && s.drawCalls > b.drawCalls) over.push('drawCalls');
  if (b.tris !== undefined && s.tris > b.tris) over.push('tris');
  if (b.memMB !== undefined && s.memMB > b.memMB) over.push('memMB');
  if (b.fps !== undefined && s.fps < b.fps) over.push('fps');
  return over;
}
