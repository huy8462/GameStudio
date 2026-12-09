// Kiểu cây thoại và thứ tự hiển thị nút cho bảng hội thoại (T-0087; SCR-DLG-01, FR-DLG-20…24; SCH-DLG-01).

export interface Choice {
  text: string;
  if?: string;
  next: string;
}
export interface Node {
  speaker: string;
  text: string;
  next?: string;
  choices?: Choice[];
}
export interface Tree {
  id: string;
  npc: string;
  start: { node: string; if?: string }[];
  nodes: Record<string, Node>;
}
export interface Issue {
  node: string;
  code: string;
  message: string;
}

/** Thứ tự hiển thị: duyệt theo chiều sâu từ start, nút không tới được để cuối. */
export function order(t: Tree): { id: string; depth: number }[] {
  const out: { id: string; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (id: string, depth: number) => {
    const n = t.nodes[id];
    if (!n || seen.has(id)) return;
    seen.add(id);
    out.push({ id, depth });
    for (const nx of [n.next, ...(n.choices ?? []).map((c) => c.next)]) if (nx && nx !== 'end') walk(nx, depth + 1);
  };
  t.start.forEach((s) => walk(s.node, 0));
  for (const id of Object.keys(t.nodes)) if (!seen.has(id)) out.push({ id, depth: 0 });
  return out;
}
