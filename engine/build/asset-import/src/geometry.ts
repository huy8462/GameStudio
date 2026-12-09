// T-0041 (MOD-AST-03 normalize, MOD-AST-04 lod; PSC-AST-02, 03; FR-AST-03, 04; ERR-AST-04). Trên glTF bằng
// @gltf-transform 4.5.1 + meshoptimizer 1.2.0: gộp biến đổi node vào lưới (glTF đã là mét, trục Y lên), đặt pivot giữa đáy,
// co theo kích thước thật, đặt tên `<id>-m<i>` / `<id>-mat<i>`; LOD0 ≤ trần tam giác (simplify), LOD1 40 %, LOD2 15 %.
// UV2 (xatlas) chưa làm: chỉ cần cho lightmap (lighting.bake, E5).
import type { Document } from '@gltf-transform/core';
import { NodeIO, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  clearNodeTransform,
  cloneDocument,
  flatten,
  getBounds,
  prune,
  simplify,
  transformMesh,
  weld,
} from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

export const LOD_RATIOS = [1, 0.4, 0.15] as const;

let io: NodeIO | undefined;
export async function getIO(): Promise<NodeIO> {
  if (io) return io;
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  return io;
}

function primTris(p: Primitive): number {
  const idx = p.getIndices();
  const pos = p.getAttribute('POSITION');
  if (p.getMode() !== 4) return 0; // chỉ TRIANGLES
  return Math.floor((idx ? idx.getCount() : (pos?.getCount() ?? 0)) / 3);
}

export function countTris(doc: Document): number {
  let n = 0;
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) n += primTris(p);
  return n;
}

export interface NormalizeOptions {
  id: string;
  /** Kích thước thật [x, y, z] (m): co đều theo cạnh lớn nhất. */
  realSize?: [number, number, number];
}

/** PSC-AST-02: bake biến đổi, pivot (tâm x, đáy y, tâm z) về gốc, co theo realSize, đổi tên. Trả kích thước sau chuẩn hoá. */
export async function normalize(doc: Document, o: NormalizeOptions): Promise<[number, number, number]> {
  await doc.transform(flatten());
  for (const node of doc.getRoot().listNodes()) if (node.getMesh()) clearNodeTransform(node);
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  if (!scene) throw new Error('glTF không có scene');
  doc.getRoot().setDefaultScene(scene); // glTFast cần cảnh mặc định (T-0044)
  const b = getBounds(scene);
  const size = [0, 1, 2].map((i) => (b.max[i] as number) - (b.min[i] as number)) as [number, number, number];
  const maxSize = Math.max(...size);
  if (!(maxSize > 0)) throw new Error('mô hình rỗng (bao bằng 0)');
  const s = o.realSize ? Math.max(...o.realSize) / maxSize : 1;
  const px = ((b.min[0] as number) + (b.max[0] as number)) / 2;
  const py = b.min[1] as number;
  const pz = ((b.min[2] as number) + (b.max[2] as number)) / 2;
  // ma trận cột: co s sau khi dời -pivot.
  const m = [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, -px * s, -py * s, -pz * s, 1];
  for (const mesh of doc.getRoot().listMeshes()) transformMesh(mesh, m as Parameters<typeof transformMesh>[1]);
  doc
    .getRoot()
    .listMeshes()
    .forEach((x, i) => x.setName(`${o.id}-m${i}`));
  doc
    .getRoot()
    .listMaterials()
    .forEach((x, i) => x.setName(`${o.id}-mat${i}`));
  const root = doc
    .getRoot()
    .listNodes()
    .find((n) => !n.getParentNode());
  root?.setName(o.id);
  return size.map((v) => Math.round(v * s * 1000) / 1000) as [number, number, number];
}

async function simplified(doc: Document, ratio: number): Promise<Document> {
  const d = cloneDocument(doc);
  if (ratio < 1) {
    await d.transform(
      weld(),
      simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.01, lockBorder: true }),
      prune(),
    );
  }
  return d;
}

export interface LodSet {
  docs: Document[];
  tris: number[];
}

/** PSC-AST-03: LOD0 trong trần `cap` (≤ cap·1,05, không thì ERR-AST-04), LOD1/LOD2 theo tỉ lệ so LOD0. */
/** keep (T-0064): LOD1/2 sao y LOD0 — lưới khối ít tam giác, simplify gộp hộp làm vật co nhỏ ở xa. */
export async function makeLods(src: Document, cap: number, keep = false): Promise<LodSet> {
  const t0 = countTris(src);
  const lod0 = t0 <= cap ? cloneDocument(src) : await simplified(src, cap / t0);
  const tris0 = countTris(lod0);
  if (tris0 > cap * 1.05)
    throw Object.assign(new Error(`LOD0 ${tris0} tam giác vượt trần ${cap}`), { code: 'ERR-AST-04' });
  const docs = [lod0];
  for (const r of LOD_RATIOS.slice(1)) docs.push(keep ? cloneDocument(lod0) : await simplified(lod0, r));
  return { docs, tris: docs.map(countTris) };
}
