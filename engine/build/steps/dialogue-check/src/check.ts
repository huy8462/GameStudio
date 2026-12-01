// T-0056 (PSC-DLG-01, ALG-DLG-01; MOD-DLG-08; FR-DLG-05, 06): kiểm một cây thoại tĩnh (dialogue/1).
// Lỗi: unreachable (nút không tới được từ start), dead_end (không next, không choices; 'end' là đích hợp lệ), missing_node,
// expr (biểu thức sai cú pháp/định danh/kiểu), always_false (hằng sai), unknown_ref (hiệu ứng trỏ biến không có),
// fallback_lines (NPC ai/hybrid < 3 câu dự phòng). Định danh giống GameState của player: flag.*, counter.*, quest.*.state,
// item.* (vật phẩm khai báo ngầm qua give_item/take_item), hour.
import { compile, parse, type ExprContextSpec, type ExprType } from '@gamestudio/expr';

export interface Act {
  op: string;
  target: string;
  value?: number | boolean;
}
export interface Choice {
  text: string;
  if?: string;
  do?: Act[];
  next: string;
}
export interface DlgNode {
  speaker: string;
  text: string;
  next?: string;
  do?: Act[];
  choices?: Choice[];
}
export interface Dialogue {
  id: string;
  npc: string;
  start: { node: string; if?: string; priority?: number }[];
  nodes: Record<string, DlgNode>;
  barks?: { text: string; if?: string }[];
  fallbackLines?: string[];
}
export interface Issue {
  tree: string;
  node: string;
  code: 'unreachable' | 'dead_end' | 'missing_node' | 'expr' | 'always_false' | 'unknown_ref' | 'fallback_lines';
  message: string;
}

const QUEST = ['chua_nhan', 'dang_lam', 'xong'];

/** Định danh biểu thức từ game.json.state (cùng luật phân loại với GameState.cs) + vật phẩm + hour. */
export function stateSpec(state: Record<string, unknown>, items: Iterable<string>): ExprContextSpec {
  const idents: Record<string, ExprType> = {};
  for (const k of Object.keys(state).sort()) {
    const v = state[k];
    if (typeof v === 'boolean') idents[`flag.${k}`] = 'bool';
    else if (typeof v === 'number') idents[`counter.${k}`] = 'number';
    else if (typeof v === 'string' && QUEST.includes(v)) idents[`quest.${k}.state`] = 'string';
  }
  for (const i of [...new Set(items)].sort()) idents[`item.${i}`] = 'number';
  idents['hour'] = 'number';
  return { idents, fns: {} };
}

/** Vật phẩm nhắc tới trong hiệu ứng give_item/take_item của các cây thoại. */
export function itemsOf(trees: readonly Dialogue[]): string[] {
  const out = new Set<string>();
  const add = (a?: Act[]): void =>
    a?.forEach((x) => (x.op === 'give_item' || x.op === 'take_item') && out.add(x.target));
  for (const t of trees)
    for (const n of Object.values(t.nodes)) [n.do, ...(n.choices ?? []).map((c) => c.do)].forEach(add);
  return [...out].sort();
}

export function checkDialogue(t: Dialogue, spec: ExprContextSpec, mode: string): Issue[] {
  const out: Issue[] = [];
  const err = (node: string, code: Issue['code'], message: string): void =>
    void out.push({ tree: t.id, node, code, message });
  const ids = new Set(Object.keys(t.nodes));
  const edges = (n: DlgNode): string[] => [...(n.next ? [n.next] : []), ...(n.choices ?? []).map((c) => c.next)];
  // Nút đích thiếu.
  for (const s of t.start) if (!ids.has(s.node)) err(s.node, 'missing_node', `start trỏ nút '${s.node}' không có`);
  for (const [id, n] of Object.entries(t.nodes))
    for (const e of edges(n)) if (e !== 'end' && !ids.has(e)) err(id, 'missing_node', `trỏ nút '${e}' không có`);
  // Tới được (BFS từ mọi start).
  const seen = new Set<string>();
  const queue = t.start.map((s) => s.node).filter((x) => ids.has(x));
  while (queue.length > 0) {
    const id = queue.shift() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of edges(t.nodes[id] as DlgNode)) if (e !== 'end' && ids.has(e) && !seen.has(e)) queue.push(e);
  }
  for (const id of [...ids].sort()) {
    if (!seen.has(id)) err(id, 'unreachable', 'không tới được từ nút bắt đầu nào');
    const n = t.nodes[id] as DlgNode;
    if (!n.next && (n.choices ?? []).length === 0)
      err(id, 'dead_end', "nhánh cụt: không có next/choices (dùng next: 'end' để kết thúc)");
  }
  // Biểu thức.
  const expr = (node: string, src: string | undefined): void => {
    if (!src) return;
    const r = compile(src, spec);
    if (!r.ok) return err(node, 'expr', `'${src}': ${r.error.code} tại ${r.error.pos} (${r.error.message})`);
    if (r.value.type !== 'bool') return err(node, 'expr', `'${src}': không phải điều kiện đúng/sai`);
    const ast = parse(src);
    const constant = ast.ok && !JSON.stringify(ast.value).includes('"t":"ident"');
    if (constant && r.value.eval({ ident: () => 0, call: () => 0 }) === false)
      err(node, 'always_false', `'${src}' luôn sai`);
  };
  for (const s of t.start) expr(s.node, s.if);
  for (const [id, n] of Object.entries(t.nodes)) for (const c of n.choices ?? []) expr(id, c.if);
  for (const b of t.barks ?? []) expr('barks', b.if);
  // Tham chiếu biến của hiệu ứng.
  const has = (kind: string, name: string): boolean =>
    kind === 'quest' ? `quest.${name}.state` in spec.idents : `${kind}.${name}` in spec.idents;
  const acts = (id: string, a?: Act[]): void =>
    a?.forEach((x) => {
      const kind = x.op.startsWith('quest_')
        ? 'quest'
        : x.op === 'set_flag'
          ? 'flag'
          : x.op === 'add_counter'
            ? 'counter'
            : '';
      if (kind && !has(kind, x.target))
        err(id, 'unknown_ref', `${x.op} '${x.target}': game.json.state không có biến này`);
    });
  for (const [id, n] of Object.entries(t.nodes))
    [n.do, ...(n.choices ?? []).map((c) => c.do)].forEach((a) => acts(id, a));
  if ((mode === 'ai' || mode === 'hybrid') && (t.fallbackLines ?? []).length < 3)
    err('fallbackLines', 'fallback_lines', 'NPC ai/hybrid cần ≥ 3 câu dự phòng (FR-DLG-05)');
  return out;
}
