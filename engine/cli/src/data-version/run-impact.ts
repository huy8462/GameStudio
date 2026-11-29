// T-0032 (FR-INT-19, AC-01-05; PSC-GEN-03): so dữ liệu hiện tại với bản chụp của phiên bản đã build gần nhất,
// liệt kê con trỏ đổi, bước + zone cần build lại và ước lượng (impact/1). Chỉ đọc.
import { join } from 'node:path';

import { diffPointers, impact, type ImpactResult } from '@gamestudio/schema';

import { loadGameData, zonesOf } from '../orchestrator/game-data.js';
import { loadGraph } from '../orchestrator/graph.js';
import { latestVersion, readSnapshot } from './versions.js';

export interface ImpactReport extends ImpactResult {
  schema: 'impact/1';
  /** Phiên bản dữ liệu đã build gần nhất (0: chưa build). */
  dataVersion: number;
  /** Phiên bản sẽ tạo khi build lại (= dataVersion khi không đổi gì). */
  nextVersion: number;
  changed: string[];
}

export function runImpact(o: {
  gameDir: string;
  stepsDir: string;
  buildDir?: string;
}): { ok: true; report: ImpactReport } | { ok: false; message: string } {
  const buildDir = o.buildDir ?? join(o.gameDir, 'build');
  const g = loadGraph(o.stepsDir);
  if (!g.ok) return { ok: false, message: g.error.message };
  const data = loadGameData(o.gameDir);
  const last = latestVersion(buildDir);
  const prev = last ? (readSnapshot(buildDir, last.n) ?? {}) : {};
  const changed = diffPointers(prev, data);
  const zones = zonesOf(data);
  const worldZones = ((data['world.json'] as { zones?: { id?: string }[] } | undefined)?.zones ?? []).map((z) => z.id);
  const steps = [...g.value.steps.values()].map((s) => ({
    id: s.id,
    deps: s.deps,
    perZone: s.perZone,
    dataPointers: s.inputs.dataPointers,
  }));
  const r = impact(changed, {
    steps,
    allZones: zones,
    zonesOf: (p) => {
      const m = /^\/world\.json\/zones\/(\d+)/.exec(p);
      const id = m ? worldZones[Number(m[1])] : undefined;
      return id !== undefined ? [id] : undefined;
    },
  });
  const v = last?.n ?? 0;
  return {
    ok: true,
    report: { schema: 'impact/1', dataVersion: v, nextVersion: changed.length > 0 ? v + 1 : v, changed, ...r },
  };
}
