// T-0041 (MOD-AST-05, PSC-AST-04, FR-AST-05, CFG-AST-06). Đồng bộ màu vật liệu CC0 với palette: màu trung bình (hệ số
// baseColor × trung bình texture) → màu palette vai trò `vat_lieu` gần nhất theo ΔE2000 → dịch a, b theo hệ số 0,7, giữ L.
// Cách áp: nhân hệ số baseColorFactor (không sửa từng điểm ảnh như PSC-AST-04; lệch ghi CR). Gộp vật liệu trùng (dedup),
// cảnh báo khi > 4 vật liệu (atlas: phiếu sau). Palette không có vai trò `vat_lieu` → bỏ qua, ghi cảnh báo.
import { PropertyType, type Document, type Material } from '@gltf-transform/core';
import { dedup } from '@gltf-transform/functions';
import sharp from 'sharp';

import { deltaE2000, hexToRgb, labToRgb, linearToSrgb, rgbToLab, srgbToLinear, type Rgb } from './color.js';

export const SHIFT = 0.7;
export const MAX_MATERIALS = 4;

export interface PaletteColor {
  id: string;
  hex: string;
  role: string;
}

export interface SyncReport {
  materials: number;
  shifted: { material: string; target: string; deltaE: number }[];
  warnings: string[];
}

async function meanTexture(m: Material): Promise<Rgb | undefined> {
  const tex = m.getBaseColorTexture();
  const img = tex?.getImage();
  if (!img) return undefined;
  const st = await sharp(Buffer.from(img)).removeAlpha().stats();
  const c = st.channels;
  return [(c[0]?.mean ?? 0) / 255, (c[1]?.mean ?? 0) / 255, (c[2]?.mean ?? 0) / 255];
}

export async function syncMaterials(doc: Document, palette: PaletteColor[]): Promise<SyncReport> {
  await doc.transform(dedup({ propertyTypes: [PropertyType.MATERIAL, PropertyType.TEXTURE] }));
  const mats = doc.getRoot().listMaterials();
  const report: SyncReport = { materials: mats.length, shifted: [], warnings: [] };
  if (mats.length > MAX_MATERIALS) report.warnings.push(`${mats.length} vật liệu > ${MAX_MATERIALS} (chưa gộp atlas)`);
  const targets = palette
    .filter((c) => c.role === 'vat_lieu')
    .map((c) => ({ id: c.id, lab: rgbToLab(hexToRgb(c.hex)) }));
  if (targets.length === 0) {
    report.warnings.push('palette không có màu vai trò vat_lieu: bỏ qua đồng bộ màu');
    return report;
  }
  for (const m of mats) {
    const f = m.getBaseColorFactor();
    const texMean = await meanTexture(m);
    // Màu thấy được (sRGB) = hệ số (tuyến tính) × texture (sRGB → tuyến tính).
    const lin: Rgb = texMean ? (srgbToLinear(texMean).map((v, i) => v * (f[i] as number)) as Rgb) : [f[0], f[1], f[2]];
    const avg = rgbToLab(linearToSrgb(lin));
    let best = targets[0] as (typeof targets)[number];
    let bestD = Infinity;
    for (const t of targets) {
      const d = deltaE2000(avg, t.lab);
      if (d < bestD) [best, bestD] = [t, d];
    }
    const shifted = rgbToLab(
      labToRgb([avg[0], avg[1] + (best.lab[1] - avg[1]) * SHIFT, avg[2] + (best.lab[2] - avg[2]) * SHIFT]),
    );
    const want = srgbToLinear(labToRgb(shifted));
    const k = lin.map((l, i) => (l > 1e-4 ? (want[i] ?? l) / l : 1));
    m.setBaseColorFactor(
      [f[0] * (k[0] ?? 1), f[1] * (k[1] ?? 1), f[2] * (k[2] ?? 1), f[3]].map(
        (v) => Math.round(Math.min(1, Math.max(0, v)) * 1e4) / 1e4,
      ) as [number, number, number, number],
    );
    report.shifted.push({ material: m.getName(), target: best.id, deltaE: Math.round(bestD * 100) / 100 });
  }
  return report;
}
