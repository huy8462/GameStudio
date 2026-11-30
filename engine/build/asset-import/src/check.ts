// T-0041 (EP-AST-04, FR-AST-29, ERR-AST-03; AC-03-04). Kiểm provenance của asset: mỗi asset được dùng (hoặc mọi asset
// trong registry khi không chỉ định) phải có bản ghi, tệp provenance hợp lệ provenance/1 khớp id + phiên bản, bằng chứng
// cc0 còn và đúng sha256, license CC0 hoặc ngoại lệ. Kết quả theo report/1 checks: mỗi asset một mục pass/fail kèm lý do.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { sha256Hex, validate } from '@gamestudio/schema';

import { readRegistry, type AssetRecord } from './registry.js';

export interface AssetCheck {
  id: string;
  result: 'pass' | 'fail';
  message: string;
}

/** `ref` dạng `<id>` (bản mới nhất) hoặc `<id>@<n>`. */
export function resolveRef(reg: readonly AssetRecord[], ref: string): AssetRecord | undefined {
  const [id, v] = ref.split('@');
  const all = reg.filter((a) => a.id === id);
  if (v !== undefined) return all.find((a) => a.version === Number(v));
  return all.sort((a, b) => b.version - a.version)[0];
}

function checkOne(assetsDir: string, rec: AssetRecord, exceptions: readonly string[]): string | undefined {
  const p = join(assetsDir, rec.provenanceRef);
  if (!rec.provenanceRef || !existsSync(p)) return 'thiếu tệp provenance';
  let prov: Record<string, unknown>;
  try {
    prov = JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>;
  } catch {
    return 'provenance không phải JSON';
  }
  const errs = validate('provenance', prov);
  if (errs.length > 0) return `provenance sai schema: ${errs[0]?.message ?? ''}`;
  if (prov['assetId'] !== rec.id || prov['version'] !== rec.version) return 'provenance không khớp id/phiên bản';
  if (prov['type'] === 'cc0') {
    const ev = prov['evidence'] as { file: string; sha256: string };
    const evPath = join(assetsDir, ev.file);
    if (!existsSync(evPath) || sha256Hex(readFileSync(evPath)) !== ev.sha256)
      return 'thiếu hoặc sai bằng chứng license';
    if (prov['license'] !== 'CC0-1.0' && !exceptions.includes(String(prov['url'])))
      return `license ${String(prov['license'])} không được duyệt`;
  }
  if (!existsSync(join(assetsDir, rec.files.lod0))) return 'thiếu tệp lod0';
  return undefined;
}

export function checkAssets(
  assetsDir: string,
  o: { refs?: readonly string[]; exceptions?: readonly string[] } = {},
): { result: 'pass' | 'fail'; checks: AssetCheck[] } {
  const reg = readRegistry(assetsDir);
  const targets = o.refs ?? [...new Set(reg.map((a) => `${a.id}@${a.version}`))];
  const checks: AssetCheck[] = [];
  for (const ref of [...targets].sort()) {
    const rec = resolveRef(reg, ref);
    const why = rec ? checkOne(assetsDir, rec, o.exceptions ?? []) : 'không có trong registry';
    checks.push({ id: ref, result: why ? 'fail' : 'pass', message: why ?? 'provenance hợp lệ' });
  }
  return { result: checks.some((c) => c.result === 'fail') ? 'fail' : 'pass', checks };
}
