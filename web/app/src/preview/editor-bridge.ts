// EditorBridge phía SPA (IF-WEB-05; TSD-08 §3.4; FR-WEB-16, 18, 20). T-0079.
// Khung xem trước là iframe cùng nguồn chạy trang player (/engine/<semver>/index.html, cùng engineVersion với bản xuất bản).
// Lệnh sống qua unityInstance.SendMessage('GameStudio', …): SetTimeOfDay, StatsStream. Đổi zone/tier/góc QA nạp lại khung
// với tham số (?zone=, ?tier=, ?view=) vì player W2 chỉ Boot một lần mỗi trang (CR-14).
// W3 (T-0084, MOD-RTM-16 phía player: EditorMode/*.cs): chế độ biên tập, bay tự do, chọn/tô viền, gizmo bám đất/lưới,
// chạm điểm trên cảnh (tuần tra, vị trí lịch trình, thả asset), áp nóng dữ liệu runtime (FR-WEB-17, 21, 22, FR-CHR-42, 44).
// T-0088: player nhận nguyên tệp runtime ({files}) thay vì JSON Patch; toạ độ thả là phần khung (khung co giãn theo DPR).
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

export type Tool = 'select' | 'move' | 'rotate' | 'scale' | 'points' | 'none';
export type GridSnap = 0 | 0.5 | 1 | 5;
export interface PickEvt {
  objectId: string;
  pointer: string;
}
export interface GizmoEvt {
  pointer: string;
  kind: 'position' | 'rotation' | 'scale';
  value: number[];
  done: boolean;
}
export interface PointEvt {
  req?: number;
  hit: boolean;
  x: number;
  y: number;
  z: number;
  onNav: boolean;
}

/** Tệp dữ liệu player áp nóng được (EditMode/RuntimeDataApplier.cs). */
export const RUNTIME_FILE = /^(dialogue|entities\/npc|entities\/animals)\/[^/]+\.json$/;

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

  private send(method: string, arg: unknown = ''): void {
    this.unity()?.SendMessage('GameStudio', method, typeof arg === 'string' ? arg : JSON.stringify(arg));
  }

  /** Chế độ biên tập: dừng người chơi, camera bay tự do, nhận chọn/gizmo (chỉ khi Boot mode=preview). */
  editMode(on: boolean): void {
    this.send('EditMode', { on });
  }

  setCamera(mode: 'free' | 'player'): void {
    this.send('SetCamera', mode);
  }

  setTool(tool: Tool, snap: { ground: boolean; grid: GridSnap }): void {
    this.send('SetTool', { tool, groundSnap: snap.ground, grid: snap.grid });
  }

  highlight(objectId: string | null): void {
    this.send('Highlight', objectId ?? '');
  }

  /** Áp nóng tệp chỉ runtime (DDD-04 Engine.applyRuntimeData, FR-WEB-17): gửi nguyên giá trị tệp NPC, động vật, thoại;
   * player trả gs:applied {applied, reload} (T-0088, CR-15). */
  applyRuntimeFiles(files: Record<string, unknown>): void {
    if (Object.keys(files).length > 0) this.send('ApplyRuntimeData', { files });
  }

  /** Vật đặt chờ build: hộp proxy tại vị trí (PSC-WEB-13). */
  showProxy(id: string, position: readonly number[]): void {
    this.send('ShowProxy', { id, position });
  }

  /** Điểm mặt đất dưới vị trí khung (phần 0..1 theo rộng/cao, gốc trên-trái) → sự kiện gs:ground {req,…}. */
  pickGround(fx: number, fy: number, req: number): void {
    this.send('PickGround', { x: fx, y: fy, req });
  }

  resetSeed(): void {
    this.send('ResetSeed', '');
  }

  setHour(h: number): void {
    this.send('SetHour', String(h));
  }

  /** Nghe sự kiện gs:* của player trong iframe; trả hàm huỷ. */
  on(
    kind: 'stats' | 'state' | 'perf' | 'pick' | 'gizmo' | 'point' | 'ground' | 'applied',
    fn: (detail: unknown) => void,
  ): () => void {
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
