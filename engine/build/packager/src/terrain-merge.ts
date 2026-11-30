// T-0048 (PSC-CLI-02 bước 3 gộp lưới; MOD-WLD-13; A56 G-E4: draw call 188 > 120). Gộp các khối địa hình LOD lõi của zone
// thành 2 × 2 khối (mỗi góc phần tư một glb, giữ được loại bỏ theo khung nhìn): đọc glb chunk (Meshopt), dời node vào
// lưới, gộp primitive cùng vật liệu (join), nén Meshopt lại. 64 khối 64 m → 4 khối, bớt ~20 lượt vẽ địa hình mỗi khung.
// Tất định: chunk sắp theo tên, gltf-transform 4.5.1 + meshoptimizer 1.2.0.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  dedup,
  dequantize,
  flatten,
  join as joinPrims,
  meshopt,
  mergeDocuments,
  prune,
} from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

let io: NodeIO | undefined;
async function getIO(): Promise<NodeIO> {
  if (io) return io;
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  return io;
}

/** Tên chunk `<cx>_<cz>` → góc phần tư theo trung vị cx, cz của zone (0..3). */
export function quadrantOf(names: readonly string[]): Map<string, number> {
  const parse = (n: string): [number, number] => {
    const [a, b] = n.split('_').map(Number);
    return [a ?? 0, b ?? 0];
  };
  const xs = [...new Set(names.map((n) => parse(n)[0]))].sort((a, b) => a - b);
  const zs = [...new Set(names.map((n) => parse(n)[1]))].sort((a, b) => a - b);
  const mx = xs[Math.floor(xs.length / 2)] ?? 0;
  const mz = zs[Math.floor(zs.length / 2)] ?? 0;
  return new Map(names.map((n) => [n, (parse(n)[0] >= mx ? 1 : 0) + (parse(n)[1] >= mz ? 2 : 0)]));
}

/** Gộp `chunks/<c>/lod<lod>.glb` theo góc phần tư; trả {tên tệp: glb} sắp theo tên. */
export async function mergeTerrainLod(
  chunksDir: string,
  chunkNames: readonly string[],
  lod: number,
): Promise<Map<string, Buffer>> {
  const nio = await getIO();
  const q = quadrantOf(chunkNames);
  const out = new Map<string, Buffer>();
  for (let k = 0; k < 4; k++) {
    const names = chunkNames.filter((n) => q.get(n) === k).sort();
    if (names.length === 0) continue;
    const doc = new Document();
    const scene = doc.createScene('terrain');
    doc.getRoot().setDefaultScene(scene);
    for (const n of names) {
      const src = await nio.readBinary(new Uint8Array(readFileSync(join(chunksDir, n, `lod${lod}.glb`))));
      const map = mergeDocuments(doc, src);
      for (const s of src.getRoot().listScenes())
        for (const child of s.listChildren()) {
          const node = map.get(child);
          if (node) scene.addChild(node as never);
        }
    }
    for (const s of doc.getRoot().listScenes()) if (s !== scene) s.dispose();
    // Một buffer, gộp primitive cùng vật liệu (mọi chunk dùng vật liệu địa hình chung của player).
    const buf = doc.getRoot().listBuffers()[0];
    for (const a of doc.getRoot().listAccessors()) if (buf) a.setBuffer(buf);
    await doc.transform(dequantize(), dedup(), flatten(), joinPrims({ keepNamed: false }), prune());
    await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    out.set(`q${k}.glb`, Buffer.from(await nio.writeBinary(doc)));
  }
  return out;
}
