// T-0081 (PSC-GEN-03, FR-INT-24, FR-WEB-17): ảnh hưởng của một nhóm con trỏ trên dữ liệu trong bộ nhớ (Web Studio dùng
// cho thẻ đề xuất và huy hiệu "Áp ngay / Cần build"). Đồ thị bước đọc một lần mỗi thư mục steps.
import { impact, type ImpactResult } from '@gamestudio/schema';

import { loadGraph } from '../orchestrator/graph.js';

type Steps = { id: string; deps: string[]; perZone: boolean; dataPointers: string[] }[];
const cache = new Map<string, Steps>();

function stepsOf(stepsDir: string): Steps {
  const hit = cache.get(stepsDir);
  if (hit) return hit;
  const g = loadGraph(stepsDir);
  if (!g.ok) throw new Error(`impactFor: ${g.error.message}`);
  const steps = [...g.value.steps.values()].map((s) => ({
    id: s.id,
    deps: [...s.deps],
    perZone: s.perZone,
    dataPointers: [...s.inputs.dataPointers],
  }));
  cache.set(stepsDir, steps);
  return steps;
}

export function impactFor(stepsDir: string, data: Record<string, unknown>, pointers: readonly string[]): ImpactResult {
  const zones = ((data['world.json'] as { zones?: { id?: string }[] } | undefined)?.zones ?? []).map((z) => z.id ?? '');
  return impact(pointers, {
    steps: stepsOf(stepsDir),
    allZones: zones.filter((z) => z !== ''),
    zonesOf: (p) => {
      const m = /^\/world\.json\/zones\/(\d+)/.exec(p);
      const id = m ? zones[Number(m[1])] : undefined;
      return id ? [id] : undefined;
    },
  });
}
