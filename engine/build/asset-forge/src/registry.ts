// T-0042 (MOD-AST-07 registry; PSC-AST-05; FR-AST-08, 13). Đăng ký generator theo họ. Mỗi họ: id, phiên bản semver,
// schema tham số, loại trần tam giác (CFG-AST-02), hàm dựng (params, rng) → MeshBuilder. Họ mới = phiếu riêng (FR-AST-13).
import type { Pcg32 } from '@gamestudio/rng';

import { MeshBuilder } from './mesh.js';
import { PRIMITIVES, withDefaults } from './primitives.js';

export interface Generator {
  family: string;
  version: string;
  capKind: string;
  paramsSchema: object;
  /** Schema cụ thể theo tham số (vd. primitive theo `type`); thiếu thì dùng paramsSchema. */
  schemaFor?: (params: Record<string, unknown>) => object;
  build: (params: Record<string, unknown>, rng: Pcg32) => MeshBuilder;
  /** T-0064: không simplify LOD1/2 (họ khối: hộp bị gộp làm vật co nhỏ ở xa). */
  lodKeep?: boolean;
}

const generators = new Map<string, Generator>();

export function registerGenerator(g: Generator): void {
  generators.set(g.family, g);
}

export function getGenerator(family: string): Generator | undefined {
  return generators.get(family);
}

export function listFamilies(): string[] {
  return [...generators.keys()].sort();
}

/** Họ `primitive` (FR-AST-07): params {type: <tên primitive>, ...tham số của primitive}. */
registerGenerator({
  family: 'primitive',
  version: '1.0.0',
  capKind: 'prop-vua',
  paramsSchema: {
    type: 'object',
    required: ['type'],
    properties: { type: { enum: Object.keys(PRIMITIVES).sort() } },
    additionalProperties: true,
  },
  schemaFor: (params) => {
    const d = PRIMITIVES[String(params['type'])];
    return d
      ? {
          type: 'object',
          properties: { type: { const: params['type'] }, ...d.schema.properties },
          additionalProperties: false,
        }
      : { type: 'object', required: ['type'], properties: { type: { enum: Object.keys(PRIMITIVES).sort() } } };
  },
  build: (params, rng) => {
    const d = PRIMITIVES[String(params['type'])];
    if (!d) throw new Error(`không có primitive ${String(params['type'])}`);
    const mb = new MeshBuilder();
    d.build(mb, withDefaults(d, params), rng);
    return mb;
  },
});
