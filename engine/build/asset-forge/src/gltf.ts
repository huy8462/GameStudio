// T-0042 (MOD-AST-07; PSC-AST-05; NFR-AST-03). MeshBuilder → glTF Document: một mesh, mỗi khe vật liệu một primitive,
// vật liệu PBR màu đặc theo bảng màu khe (ghi đè bằng `materialRefs` dạng {slot: '#rrggbb'}); thứ tự khe sắp theo tên để
// glb tất định. Collider đơn giản (PSC-AST-05): AABB; thuôn (tỉ lệ cạnh > 3) → capsule theo trục dài.
import { Document } from '@gltf-transform/core';

import { bounds, type MeshBuilder, type V3 } from './mesh.js';

export const SLOT_COLORS: Readonly<Record<string, string>> = {
  go: '#7a5a3a',
  da: '#8a8679',
  ngoi: '#9c4a32',
  tuong: '#d8cbb0',
  dat: '#9a5f3c',
  kim: '#6c6f73',
  rom: '#c9a25a',
};

const lin = (hex: string): [number, number, number] =>
  [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];

export function toDocument(mb: MeshBuilder, name: string, colors: Readonly<Record<string, string>> = {}): Document {
  const doc = new Document();
  const buf = doc.createBuffer();
  const mesh = doc.createMesh(name);
  for (const slot of [...mb.parts.keys()].sort()) {
    const p = mb.parts.get(slot);
    if (!p || p.idx.length === 0) continue;
    const hex = colors[slot] ?? SLOT_COLORS[slot] ?? '#808080';
    const mat = doc
      .createMaterial(slot)
      .setBaseColorFactor([...lin(hex), 1])
      .setRoughnessFactor(slot === 'kim' ? 0.45 : 0.85)
      .setMetallicFactor(slot === 'kim' ? 0.6 : 0)
      .setDoubleSided(slot === 'ngoi' || slot === 'tuong');
    const acc = (type: 'VEC3' | 'VEC2', a: number[]) =>
      doc.createAccessor().setType(type).setArray(new Float32Array(a)).setBuffer(buf);
    const prim = doc
      .createPrimitive()
      .setAttribute('POSITION', acc('VEC3', p.pos))
      .setAttribute('NORMAL', acc('VEC3', p.nrm))
      .setAttribute('TEXCOORD_0', acc('VEC2', p.uv))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(p.idx)).setBuffer(buf))
      .setMaterial(mat);
    mesh.addPrimitive(prim);
  }
  // Cảnh mặc định bắt buộc: glTFast InstantiateMainSceneAsync không dựng gì khi glb thiếu scene (turntable trống, T-0044).
  const scene = doc.createScene(name).addChild(doc.createNode(name).setMesh(mesh));
  doc.getRoot().setDefaultScene(scene);
  return doc;
}

export type Collider =
  | { shape: 'box'; center: V3; size: V3 }
  | { shape: 'capsule'; center: V3; radius: number; height: number; axis: 'x' | 'y' | 'z' };

export function autoCollider(mb: MeshBuilder): Collider {
  const { min, max } = bounds(mb);
  const size = min.map((m, i) => Math.round(((max[i] ?? m) - m) * 1000) / 1000) as V3;
  const center = min.map((m, i) => Math.round((((max[i] ?? m) + m) / 2) * 1000) / 1000) as V3;
  const sorted = [...size].sort((a, b) => b - a) as V3;
  if (sorted[0] > 3 * sorted[1]) {
    const ax = size.indexOf(sorted[0]);
    return {
      shape: 'capsule',
      center,
      radius: sorted[1] / 2,
      height: sorted[0],
      axis: (['x', 'y', 'z'] as const)[ax] ?? 'y',
    };
  }
  return { shape: 'box', center, size };
}
