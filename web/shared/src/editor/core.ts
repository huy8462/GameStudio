// Lõi store editor (MOD-WEB-21 store/undo/autosave/merge; DTO-WEB-08; SEQ-WEB-02; PSC-WEB-04 nhánh client, PSC-WEB-13).
// Không phụ thuộc React/DOM: hẹn giờ và gọi API tiêm vào để test được. T-0084.
// - apply: đổi doc cục bộ ngay, đẩy undo (≤ 100), xoá redo, hẹn lưu sau 2 s không thao tác (FR-WEB-26, 27).
// - lưu: PATCH {baseVersion, pending}; 409 → tải bản mới, áp lại pending (rebase); hỏng → bỏ pending, báo xung đột.
// - sự kiện data.version của người khác/nguồn khác: cập nhật doc; runtimeOnly → onRuntimePatch; còn lại → needsBuild.
import type { JsonPatchOp } from '@gamestudio/schema';

import type { BudgetWarning } from './budget.js';
import { apply, fileOfPtr, group, type Doc, type OpGroup } from './ops.js';

export const UNDO_LIMIT = 100;
export const AUTOSAVE_MS = 2000;

export interface SaveResult {
  version: number;
  merged: boolean;
  impact: { runtimeOnly: boolean; pointersBuild: string[] };
  warnings: BudgetWarning[];
}

export interface CoreDeps {
  save(baseVersion: number, ops: JsonPatchOp[], summary: string): Promise<SaveResult>;
  load(): Promise<{ version: number; data: Doc }>;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(h: unknown): void;
  now(): number;
}

export type SaveState = 'saved' | 'pending' | 'saving' | 'error' | 'conflict' | 'readonly';

export interface CoreState {
  version: number;
  doc: Doc;
  pending: JsonPatchOp[];
  pendingLabels: string[];
  undo: OpGroup[];
  redo: OpGroup[];
  saveState: SaveState;
  error: string | null;
  needsBuild: string[];
  warnings: BudgetWarning[];
  readonly: boolean;
}

export class EditorCore {
  s: CoreState;
  private timer: unknown = null;
  private listeners = new Set<() => void>();
  private inflight: Promise<void> | null = null;
  onRuntimePatch: (ops: JsonPatchOp[]) => void = () => undefined;

  constructor(
    private readonly deps: CoreDeps,
    init: { version: number; data: Doc; readonly?: boolean },
  ) {
    this.s = {
      version: init.version,
      doc: init.data,
      pending: [],
      pendingLabels: [],
      undo: [],
      redo: [],
      saveState: init.readonly ? 'readonly' : 'saved',
      error: null,
      needsBuild: [],
      warnings: [],
      readonly: init.readonly === true,
    };
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(p: Partial<CoreState>): void {
    this.s = { ...this.s, ...p };
    for (const l of this.listeners) l();
  }

  setReadonly(ro: boolean): void {
    this.set({ readonly: ro, saveState: ro ? 'readonly' : this.s.pending.length ? 'pending' : 'saved' });
  }

  /** Áp một nhóm thao tác cục bộ (≤ 100 ms) và hẹn lưu. */
  apply(ops: JsonPatchOp[], label: string): void {
    if (this.s.readonly || ops.length === 0) return;
    const g = group(this.s.doc, ops, label, this.deps.now());
    this.push(g.ops, label, { undo: [...this.s.undo, g].slice(-UNDO_LIMIT), redo: [] });
  }

  undoOnce(): void {
    const g = this.s.undo.at(-1);
    if (!g || this.s.readonly) return;
    this.push(g.inverse, `Hoàn tác: ${g.label}`, { undo: this.s.undo.slice(0, -1), redo: [...this.s.redo, g] });
  }

  redoOnce(): void {
    const g = this.s.redo.at(-1);
    if (!g || this.s.readonly) return;
    this.push(g.ops, g.label, { undo: [...this.s.undo, g], redo: this.s.redo.slice(0, -1) });
  }

  private push(ops: JsonPatchOp[], label: string, stacks: Pick<CoreState, 'undo' | 'redo'>): void {
    this.set({
      ...stacks,
      doc: apply(this.s.doc, ops),
      pending: [...this.s.pending, ...ops],
      pendingLabels: [...this.s.pendingLabels, label],
      saveState: 'pending',
      error: null,
    });
    this.onRuntimePatch(ops);
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    this.timer = this.deps.setTimer(() => void this.flush(), AUTOSAVE_MS);
  }

  /** Lưu ngay (đóng tab, cướp khoá, trước khi build). */
  async flush(): Promise<void> {
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    this.timer = null;
    if (this.inflight) await this.inflight;
    if (this.s.pending.length === 0 || this.s.readonly) return;
    const ops = this.s.pending;
    const labels = this.s.pendingLabels;
    this.set({ pending: [], pendingLabels: [], saveState: 'saving' });
    this.inflight = this.doSave(ops, labels).finally(() => (this.inflight = null));
    await this.inflight;
  }

  private async doSave(ops: JsonPatchOp[], labels: string[], tries = 0): Promise<void> {
    const summary = [...new Set(labels)].slice(0, 3).join('; ').slice(0, 200);
    try {
      const r = await this.deps.save(this.s.version, ops, summary);
      const nb = r.impact.runtimeOnly
        ? this.s.needsBuild
        : [...new Set([...this.s.needsBuild, ...r.impact.pointersBuild])];
      this.set({
        version: r.version,
        warnings: r.warnings,
        needsBuild: nb,
        saveState: this.s.pending.length ? 'pending' : 'saved',
      });
    } catch (e) {
      const err = e as { status?: number; message?: string };
      if (err.status === 409 && tries < 3) return this.rebase(ops, labels, tries + 1);
      // Trả pending lại để không mất thay đổi (lưu lại ở lần sau); 422 chỉ ra trường.
      this.set({
        pending: [...ops, ...this.s.pending],
        pendingLabels: [...labels, ...this.s.pendingLabels],
        saveState: 'error',
        error: err.message ?? 'Lỗi lưu',
      });
    }
  }

  /** 409: tải bản mới, áp lại thay đổi chưa lưu; chạm chỗ đã đổi → báo xung đột, giữ bản máy chủ. */
  private async rebase(ops: JsonPatchOp[], labels: string[], tries: number): Promise<void> {
    const fresh = await this.deps.load();
    const all = [...ops, ...this.s.pending];
    const allLabels = [...labels, ...this.s.pendingLabels];
    try {
      const doc = apply(fresh.data, all);
      this.set({
        version: fresh.version,
        doc,
        pending: [],
        pendingLabels: [],
        saveState: 'saving',
        undo: [],
        redo: [],
      });
      await this.doSave(all, allLabels, tries);
    } catch {
      this.set({
        version: fresh.version,
        doc: fresh.data,
        pending: [],
        pendingLabels: [],
        undo: [],
        redo: [],
        saveState: 'conflict',
        error: 'Dữ liệu đã thay đổi ở nơi khác; thay đổi chưa lưu không áp được và đã bỏ.',
      });
    }
  }

  /** PSC-WEB-13: sự kiện data.version. */
  async onServerVersion(
    e: {
      version: number;
      authorId?: string | null;
      source?: string;
      ops?: JsonPatchOp[];
      impact?: { runtimeOnly: boolean; pointersBuild?: string[] };
    },
    me: string,
  ): Promise<void> {
    if (e.version <= this.s.version && e.authorId === me && e.source === 'editor') return;
    if (e.version < this.s.version) return;
    if (this.s.pending.length > 0 || this.inflight) return; // lần lưu tới sẽ gặp 409 và rebase
    const fresh = await this.deps.load();
    if (fresh.version === this.s.version && e.authorId === me) return;
    this.set({ version: fresh.version, doc: fresh.data, undo: e.authorId === me ? this.s.undo : [], redo: [] });
    if (e.impact?.runtimeOnly && e.ops) this.onRuntimePatch(e.ops);
    else if (e.impact && !e.impact.runtimeOnly)
      this.set({ needsBuild: [...new Set([...this.s.needsBuild, ...(e.impact.pointersBuild ?? [])])] });
  }

  /** Sau khi job build xong: xoá nhãn "cần build" (FR-WEB-17). */
  clearNeedsBuild(): void {
    this.set({ needsBuild: [] });
  }

  needsBuildOf(file: string): boolean {
    return this.s.needsBuild.some((p) => fileOfPtr(p) === file);
  }
}
