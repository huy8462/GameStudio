// Bước water (T-0033; EP-WLD-06, MOD-WLD-09, PSC-WLD-09; FR-WLD-17, 19). Bước node: export run(ctx) (IF-CLI-02).
// Theo zone: water/water.glb (mặt nước ở level), water/depth.r8 (độ sâu 0,1 m/bậc trên lưới collider LOD1) +
// water/water.json (thân nước, lưới, ngưỡng nước sâu). Không có vùng nước nào chạm zone → water.json rỗng, không glb.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

import { chunksForZone, readHf, sampleH } from '@gamestudio/step-terrain-mesh';
import { Document, NodeIO } from '@gltf-transform/core';

import { buildWater, depthBytes, type Grid, type WaterBody } from './grid.js';

export { buildWater, depthBytes, pointInPolygon } from './grid.js';
export type { Grid, WaterBody, WaterResult } from './grid.js';

export interface WaterCtx {
  zone: string | null;
  inputs: { data: Record<string, unknown>; params: Record<string, unknown> };
  upstream: Record<string, { outDir: string }>;
  outDir: string;
  progress?: (pct: number, msg: string) => void;
}

export class StepDataError extends Error {
  readonly exitCode = 4;
}

const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Giải PNG 8 bit xám do heightfield/png.py ghi (bộ lọc None mỗi hàng). */
export function decodeGrayPng(buf: Buffer): { w: number; h: number; px: Uint8Array } {
  let pos = 8;
  let w = 0;
  let h = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const n = buf.readUInt32BE(pos);
    const kind = buf.toString('ascii', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + n);
    if (kind === 'IHDR') {
      w = body.readUInt32BE(0);
      h = body.readUInt32BE(4);
      if (body[9] !== 0) throw new StepDataError('mask-water.png không phải ảnh xám 8 bit');
    } else if (kind === 'IDAT') idat.push(body);
    pos += 12 + n;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const px = new Uint8Array(w * h);
  for (let r = 0; r < h; r++) {
    if (raw[r * (w + 1)] !== 0) throw new StepDataError('mask-water.png dùng bộ lọc hàng chưa hỗ trợ');
    px.set(raw.subarray(r * (w + 1) + 1, (r + 1) * (w + 1)), r * w);
  }
  return { w, h, px };
}

async function waterGlb(positions: Float32Array<ArrayBuffer>, indices: Uint32Array<ArrayBuffer>): Promise<Uint8Array> {
  const doc = new Document();
  const buf = doc.createBuffer();
  const normals = new Float32Array(positions.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(positions).setBuffer(buf))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(normals).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(indices).setBuffer(buf));
  const node = doc.createNode('water').setMesh(doc.createMesh('water').addPrimitive(prim));
  const scene = doc.createScene('water').addChild(node);
  doc.getRoot().setDefaultScene(scene);
  return new NodeIO().writeBinary(doc);
}

function zonePolygon(ctx: WaterCtx): [number, number][] {
  type Z = { id?: unknown; polygon?: unknown };
  const z = Object.entries(ctx.inputs.data)
    .filter(([k]) => k.startsWith('/world.json/zones'))
    .flatMap(([, v]) => (Array.isArray(v) ? (v as Z[]) : [v as Z]))
    .find((x) => typeof x === 'object' && x !== null && x.id === ctx.zone);
  if (!z || !Array.isArray(z.polygon)) throw new StepDataError(`water: không có zone '${ctx.zone ?? ''}'`);
  return z.polygon as [number, number][];
}

export async function run(ctx: WaterCtx): Promise<{ metrics: Record<string, number>; summary: string }> {
  const up = ctx.upstream['terrain.erode'];
  if (!up) throw new StepDataError('water: thiếu upstream terrain.erode');
  const hfDir = join(up.outDir, 'hf');
  const hf = readHf(hfDir);
  const p = ctx.inputs.params;
  const cellM = hf.meta.cellM * num(p['cellFactor'], 2);
  const chunks = chunksForZone(hf.meta, zonePolygon(ctx), 64);
  if (chunks.length === 0) throw new StepDataError(`water: zone '${ctx.zone ?? ''}' không phủ chunk nào`);
  const x0 = Math.min(...chunks.map((c) => c.x0));
  const z0 = Math.min(...chunks.map((c) => c.z0));
  const x1 = Math.max(...chunks.map((c) => c.x0 + c.size));
  const z1 = Math.max(...chunks.map((c) => c.z0 + c.size));
  const grid: Grid = {
    x0,
    z0,
    cellM,
    width: Math.round((x1 - x0) / cellM) + 1,
    height: Math.round((z1 - z0) / cellM) + 1,
  };

  const bodies = ((ctx.inputs.data['/world.json/water'] ?? []) as WaterBody[]).filter((b) => typeof b.id === 'string');
  let mask: ReturnType<typeof decodeGrayPng> | undefined;
  const inMask = (x: number, z: number): boolean => {
    mask ??= decodeGrayPng(readFileSync(join(hfDir, 'mask-water.png')));
    const c = Math.round((x - hf.meta.originLocal[0]) / hf.meta.cellM);
    const r = Math.round((z - hf.meta.originLocal[1]) / hf.meta.cellM);
    return c >= 0 && r >= 0 && c < mask.w && r < mask.h && (mask.px[r * mask.w + c] ?? 0) >= 128;
  };
  const res = buildWater(bodies, grid, (x, z) => sampleH(hf, x, z), inMask);

  const dir = join(ctx.outDir, 'water');
  mkdirSync(dir, { recursive: true });
  if (res.cells > 0) writeFileSync(join(dir, 'water.glb'), await waterGlb(res.positions, res.indices));
  writeFileSync(join(dir, 'depth.r8'), depthBytes(res.depth));
  const doc = {
    schema: 'water-zone/1',
    zone: ctx.zone,
    deepM: num(p['deepM'], 1.2),
    grid: { width: grid.width, height: grid.height, cellM, originLocal: [x0, z0], encoding: 'u8, 0,1 m/bậc' },
    bodies: res.bodies.filter((b) => b.cells > 0),
  };
  writeFileSync(join(dir, 'water.json'), `${JSON.stringify(doc, null, 2)}\n`);
  ctx.progress?.(100, 'xong');
  return {
    metrics: { bodies: doc.bodies.length, cells: res.cells, tris: res.indices.length / 3 },
    summary: `water ${ctx.zone ?? ''}: ${doc.bodies.length} vùng nước, ${res.cells} ô`,
  };
}
