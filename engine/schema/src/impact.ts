// T-0032 (MOD-GEN-08 impact.ts, PSC-GEN-03 ALG-GEN-04; FR-INT-19, AC-01-05; SRS-04 §6.2 bảng bước và thay đổi chỉ runtime).
// Thuần: từ danh sách con trỏ dữ liệu đã đổi → bước build cần chạy lại (đóng theo deps đảo), zone, ước lượng phút.
// Con trỏ dạng '/world.json/zones/0/polygon' (tệp trong data/ là đoạn đầu). Bản đồ ảnh hưởng sinh từ dataPointers của
// step.json; bộ chọn '[id={zone}]' quy về tiền tố mảng.

import { canonicalize } from './jcs.js';

export interface ImpactStep {
  id: string;
  deps: readonly string[];
  perZone: boolean;
  dataPointers: readonly string[];
}

export interface ImpactResult {
  runtimeOnly: boolean;
  buildSteps: string[];
  zones: string[];
  estimateMinutes: number;
  pointersRuntime: string[];
  pointersBuild: string[];
}

/** SRS-04 §6.2 (DDD-00 PSC-GEN-03): thay đổi chỉ runtime. Tệp con trong data/ là một đoạn có '/' thoát thành '~1';
 * đoạn mẫu kết thúc bằng '*' khớp theo tiền tố đoạn. */
export const RUNTIME_ONLY_PATTERNS: readonly string[] = [
  '/entities~1npc~1*',
  '/entities~1animals~1*',
  '/entities~1interactions~1*',
  '/dialogue~1*',
  '/world.json/atmosphere',
  '/world.json/postFx',
  '/game.json/state',
];

/** DDD-00 PSC-GEN-03 DEFAULT_MIN (phút). */
export const DEFAULT_MIN: Readonly<Record<string, number>> = {
  'world.fetch': 3,
  'world.heightfield': 2,
  'terrain.erode': 3,
  'terrain.mesh': 1,
  'terrain.splat': 1,
  materials: 2,
  assets: 5,
  water: 1,
  vegetation: 3,
  placement: 2,
  navmesh: 2,
  'lighting.bake': 90,
  audio: 1,
  'dialogue.check': 0.2,
  packager: 3,
  qa: 5,
};

const segs = (p: string): string[] => p.split('/').slice(1);

/** Bỏ bộ chọn '[id=…]' ở đoạn cuối: '/world.json/zones/[id={zone}]' → '/world.json/zones'. */
export function normalizePointer(p: string): string {
  return segs(p)
    .filter((s) => !/^\[.*\]$/.test(s))
    .reduce((acc, s) => `${acc}/${s}`, '');
}

/** a là tiền tố (theo đoạn) của b, hoặc bằng b. */
export function isPrefixOrEqual(a: string, b: string): boolean {
  const x = segs(a);
  const y = segs(b);
  return x.length <= y.length && x.every((s, i) => s === y[i]);
}

function matchesPattern(pattern: string, p: string): boolean {
  const x = segs(pattern);
  const y = segs(p);
  if (y.length < x.length) return false;
  return x.every((s, i) => (s.endsWith('*') ? (y[i] ?? '').startsWith(s.slice(0, -1)) : s === y[i]));
}

export interface ImpactContext {
  steps: readonly ImpactStep[];
  /** Zone mà con trỏ chạm tới; undefined → mọi zone. */
  zonesOf: (pointer: string) => string[] | undefined;
  allZones: readonly string[];
  /** Phút đo được gần đây (trung vị 5 lần) theo bước; thiếu thì DEFAULT_MIN. */
  history?: Readonly<Record<string, number>>;
}

/** Bước + mọi bước phụ thuộc vào nó (BFS theo deps đảo), xếp tô-pô ổn định (Kahn, hoà theo id). */
export function downstreamClosure(steps: readonly ImpactStep[], direct: ReadonlySet<string>): string[] {
  const users = new Map<string, string[]>();
  for (const s of steps) for (const d of s.deps) users.set(d, [...(users.get(d) ?? []), s.id]);
  const seen = new Set<string>();
  const queue = [...direct].filter((id) => steps.some((s) => s.id === id));
  while (queue.length > 0) {
    const id = queue.shift() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    queue.push(...(users.get(id) ?? []));
  }
  const pending = steps.filter((s) => seen.has(s.id));
  const out: string[] = [];
  while (pending.length > 0) {
    const ready = pending
      .filter((s) => s.deps.every((d) => !seen.has(d) || out.includes(d)))
      .map((s) => s.id)
      .sort();
    const next = ready[0];
    if (next === undefined) throw new Error('impact: đồ thị bước có chu trình');
    out.push(next);
    pending.splice(
      pending.findIndex((s) => s.id === next),
      1,
    );
  }
  return out;
}

export function impact(changed: readonly string[], ctx: ImpactContext): ImpactResult {
  const map = ctx.steps.flatMap((s) => s.dataPointers.map((p) => ({ pointer: normalizePointer(p), step: s.id })));
  const direct = new Set<string>();
  const rt: string[] = [];
  const bp: string[] = [];
  for (const p of changed) {
    const hits = map.filter((e) => isPrefixOrEqual(e.pointer, p) || isPrefixOrEqual(p, e.pointer));
    if (hits.length === 0 && RUNTIME_ONLY_PATTERNS.some((pat) => matchesPattern(pat, p))) {
      rt.push(p);
      continue;
    }
    bp.push(p);
    if (hits.length === 0) direct.add('packager'); // không rõ thì đóng gói lại (an toàn)
    for (const h of hits) direct.add(h.step);
  }
  const buildSteps = downstreamClosure(ctx.steps, direct);
  const anyZone = buildSteps.some((id) => ctx.steps.find((s) => s.id === id)?.perZone === true);
  const zoneSet = new Set<string>();
  if (anyZone) for (const p of bp) for (const z of ctx.zonesOf(p) ?? ctx.allZones) zoneSet.add(z);
  const zones = [...zoneSet].sort();
  let est = 0;
  for (const id of buildSteps) {
    const perZone = ctx.steps.find((s) => s.id === id)?.perZone === true;
    const each = ctx.history?.[id] ?? DEFAULT_MIN[id] ?? 1;
    est += each * (perZone ? Math.max(1, zones.length) : 1);
  }
  return {
    runtimeOnly: bp.length === 0,
    buildSteps,
    zones,
    estimateMinutes: Math.ceil(est),
    pointersRuntime: rt.sort(),
    pointersBuild: bp.sort(),
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const esc = (k: string): string => k.replace(/~/g, '~0').replace(/\//g, '~1');

/**
 * Con trỏ khác nhau giữa hai bộ dữ liệu {tệp: JSON}: đi xuống object theo khoá, mảng theo chỉ số (độ dài khác → cả
 * mảng), dừng ở giá trị khác kiểu hoặc lá. Xếp tăng dần.
 */
export function diffPointers(prev: Record<string, unknown>, cur: Record<string, unknown>): string[] {
  const out: string[] = [];
  const walk = (a: unknown, b: unknown, at: string): void => {
    if (isObj(a) && isObj(b)) {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walk(a[k], b[k], `${at}/${esc(k)}`);
      return;
    }
    if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
      a.forEach((x, i) => walk(x, b[i], `${at}/${i}`));
      return;
    }
    if (a === undefined || b === undefined ? a !== b : canonicalize(a) !== canonicalize(b)) out.push(at);
  };
  for (const f of new Set([...Object.keys(prev), ...Object.keys(cur)])) walk(prev[f], cur[f], `/${esc(f)}`);
  return out.sort();
}
