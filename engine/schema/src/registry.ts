// Danh mục schema và bảng kindByPath (DDD-00 §3.3, SCH-GEN-01…03). Nguồn duy nhất cho validate.ts và gen-validators.
import animalV1 from '../schemas/animal/1.json' with { type: 'json' };
import assetV1 from '../schemas/asset/1.json' with { type: 'json' };
import audioV1 from '../schemas/audio/1.json' with { type: 'json' };
import budgetsV1 from '../schemas/budgets/1.json' with { type: 'json' };
import cacheIndexV1 from '../schemas/cache-index/1.json' with { type: 'json' };
import commonV1 from '../schemas/common/1.json' with { type: 'json' };
import dialogueV1 from '../schemas/dialogue/1.json' with { type: 'json' };
import gameV1 from '../schemas/game/1.json' with { type: 'json' };
import importV1 from '../schemas/import/1.json' with { type: 'json' };
import interactionV1 from '../schemas/interaction/1.json' with { type: 'json' };
import navSourcesV1 from '../schemas/nav-sources/1.json' with { type: 'json' };
import npcV1 from '../schemas/npc/1.json' with { type: 'json' };
import paletteV1 from '../schemas/palette/1.json' with { type: 'json' };
import provenanceV1 from '../schemas/provenance/1.json' with { type: 'json' };
import reportV1 from '../schemas/report/1.json' with { type: 'json' };
import statusV1 from '../schemas/status/1.json' with { type: 'json' };
import stepV1 from '../schemas/step/1.json' with { type: 'json' };
import worldV1 from '../schemas/world/1.json' with { type: 'json' };
import worldDefsV1 from '../schemas/world/defs-1.json' with { type: 'json' };
import worldPartsV1 from '../schemas/world/parts-1.json' with { type: 'json' };

export const SCHEMA_KINDS = [
  'budgets',
  'game',
  'palette',
  'world',
  'animal',
  'interaction',
  'dialogue',
  'npc',
] as const;
export type SchemaKind = (typeof SCHEMA_KINDS)[number];

/** Schema của build (T-0004): step.json, report.json, cache/index.json; status/1 (T-0014); import/1 (T-0016); audio/1 sidecar âm thanh (T-0018); nav-sources/1 nguồn NavMesh (T-0019). Không nằm trong data/ nên không có kindByPath. */
export const BUILD_KINDS = [
  'step',
  'report',
  'cacheIndex',
  'status',
  'import',
  'audio',
  'navSources',
  'provenance',
  'asset',
] as const;
export type BuildKind = (typeof BUILD_KINDS)[number];
export type AnyKind = SchemaKind | BuildKind;

const BASE = 'https://gamestudio.local/schema';

/** Mọi tài liệu schema (gốc + phần dùng chung được $ref). */
export const SCHEMA_DOCS: readonly object[] = [
  commonV1,
  worldPartsV1,
  worldDefsV1,
  budgetsV1,
  gameV1,
  paletteV1,
  worldV1,
  animalV1,
  interactionV1,
  dialogueV1,
  npcV1,
  stepV1,
  reportV1,
  cacheIndexV1,
  statusV1,
  importV1,
  audioV1,
  navSourcesV1,
  provenanceV1,
  assetV1,
];

/** $id của schema gốc theo kind. */
export const ROOT_IDS: Readonly<Record<AnyKind, string>> = {
  budgets: `${BASE}/budgets/1.json`,
  game: `${BASE}/game/1.json`,
  palette: `${BASE}/palette/1.json`,
  world: `${BASE}/world/1.json`,
  animal: `${BASE}/animal/1.json`,
  interaction: `${BASE}/interaction/1.json`,
  dialogue: `${BASE}/dialogue/1.json`,
  npc: `${BASE}/npc/1.json`,
  step: `${BASE}/step/1.json`,
  report: `${BASE}/report/1.json`,
  cacheIndex: `${BASE}/cache-index/1.json`,
  status: `${BASE}/status/1.json`,
  import: `${BASE}/import/1.json`,
  audio: `${BASE}/audio/1.json`,
  navSources: `${BASE}/nav-sources/1.json`,
  provenance: `${BASE}/provenance/1.json`,
  asset: `${BASE}/asset/1.json`,
};

/** Đường dẫn tương đối `games/<id>/`, dùng '/'. */
const KIND_BY_PATH: readonly [RegExp, SchemaKind][] = [
  [/^data\/budgets\.json$/, 'budgets'],
  [/^data\/game\.json$/, 'game'],
  [/^data\/palette\.json$/, 'palette'],
  [/^data\/world\.json$/, 'world'],
  [/^data\/entities\/animals\/[^/]+\.json$/, 'animal'],
  [/^data\/entities\/interactions\/[^/]+\.json$/, 'interaction'],
  [/^data\/dialogue\/[^/]+\.json$/, 'dialogue'],
  [/^data\/entities\/npc\/[^/]+\.json$/, 'npc'],
];

export function kindByPath(relPath: string): SchemaKind | undefined {
  const p = relPath.replace(/\\/g, '/');
  return KIND_BY_PATH.find(([re]) => re.test(p))?.[1];
}
