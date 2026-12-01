// T-0042 (MOD-AST-07; PSC-AST-05; NFR-AST-03). MeshBuilder → glTF Document: một mesh, mỗi khe vật liệu một primitive,
// vật liệu PBR màu đặc theo bảng màu khe (ghi đè bằng `materialRefs` dạng {slot: '#rrggbb'}); thứ tự khe sắp theo tên để
// glb tất định. Collider đơn giản (PSC-AST-05): AABB; thuôn (tỉ lệ cạnh > 3) → capsule theo trục dài.
import { crc32, deflateSync } from 'node:zlib';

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

/** Cạnh ảnh bảng màu: luỹ thừa 2 ≥ số khe, tối thiểu 4 (ảnh 1 hàng/không luỹ thừa 2 ra màu rác trên WebGL, T-0051). */
export const paletteWidth = (n: number): number => Math.max(4, 2 ** Math.ceil(Math.log2(Math.max(1, n))));
export const PALETTE_H = 4;

/** PNG RGB 8 bit tối giản (paletteWidth × 4, mỗi khe một cột), tất định — ảnh bảng màu cho asset một vật liệu. */
export function paletteToPng(hexes: readonly string[]): Uint8Array {
  const w = paletteWidth(hexes.length);
  const row = Buffer.alloc(1 + w * 3);
  for (let i = 0; i < w; i++) {
    const h = hexes[Math.min(i, hexes.length - 1)] ?? '#808080';
    for (let c = 0; c < 3; c++) row[1 + i * 3 + c] = parseInt(h.slice(1 + c * 2, 3 + c * 2), 16);
  }
  const raw = Buffer.concat(Array.from({ length: PALETTE_H }, () => row));
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(PALETTE_H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * T-0048 (A56 G-E4: draw call): một primitive, một vật liệu `palette` cho cả asset — ảnh bảng màu N×1 (mỗi khe một điểm
 * ảnh, lọc NEAREST), UV0 trỏ tâm điểm ảnh của khe. Bỏ tiling UV (vật liệu màu đặc), kim loại/độ nhám chung.
 */
export function toDocument(mb: MeshBuilder, name: string, colors: Readonly<Record<string, string>> = {}): Document {
  const doc = new Document();
  const buf = doc.createBuffer();
  const slots = [...mb.parts.keys()].sort().filter((s) => (mb.parts.get(s)?.idx.length ?? 0) > 0);
  const hexes = slots.map((s) => colors[s] ?? SLOT_COLORS[s] ?? '#808080');
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  slots.forEach((slot, k) => {
    const p = mb.parts.get(slot);
    if (!p) return;
    const base = pos.length / 3;
    pos.push(...p.pos);
    nrm.push(...p.nrm);
    for (let i = 0; i < p.pos.length / 3; i++) uv.push((k + 0.5) / paletteWidth(slots.length), 0.5);
    for (const i of p.idx) idx.push(base + i);
  });
  const tex = doc.createTexture('palette').setImage(paletteToPng(hexes)).setMimeType('image/png');
  const mat = doc
    .createMaterial('palette')
    .setBaseColorTexture(tex)
    .setRoughnessFactor(0.85)
    .setMetallicFactor(0)
    .setDoubleSided(true);
  const info = mat.getBaseColorTextureInfo();
  info?.setMagFilter(9728).setMinFilter(9728); // NEAREST
  const acc = (type: 'VEC3' | 'VEC2', a: number[]) =>
    doc.createAccessor().setType(type).setArray(new Float32Array(a)).setBuffer(buf);
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', acc('VEC3', pos))
    .setAttribute('NORMAL', acc('VEC3', nrm))
    .setAttribute('TEXCOORD_0', acc('VEC2', uv))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf))
    .setMaterial(mat);
  const mesh = doc.createMesh(name).addPrimitive(prim);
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
