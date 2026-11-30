// T-0041 (MOD-AST-02, PSC-AST-01, FR-AST-01, 02; ERR-AST-01, 02; DTO-AST-03, 04). Kiểm license của asset nhập: miền
// nguồn phải trong cc0-sources.json; license chuẩn hoá về 'CC0-1.0', khác thì chỉ nhận khi URL có trong
// license-exceptions.json. Bản CLI hiện nhận tệp đã tải kèm tệp nguồn (<tệp>.source.json: url, author, title, license,
// retrievedAt, evidence?) thay vì tự tải (safe-fetch, chụp trang: phiếu sau) — vẫn kiểm cùng luật.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Cc0Source {
  name: string;
  domain: string;
  contentKinds: string[];
  approvedBy: string;
  approvedAt: string;
  apiKind: 'polyhaven' | 'page';
}

export interface SourceMeta {
  url: string;
  author: string;
  title: string;
  license: string;
  retrievedAt: string;
}

export type LicenseResult =
  | { ok: true; license: 'CC0-1.0' | string; source: Cc0Source; exception: boolean }
  | { ok: false; code: 'ERR-AST-01' | 'ERR-AST-02'; message: string };

export function loadLicenseConfig(configDir: string): { sources: Cc0Source[]; exceptions: { assetUrl: string }[] } {
  const s = JSON.parse(readFileSync(join(configDir, 'cc0-sources.json'), 'utf8')) as { sources: Cc0Source[] };
  const e = JSON.parse(readFileSync(join(configDir, 'license-exceptions.json'), 'utf8')) as {
    exceptions: { assetUrl: string }[];
  };
  return { sources: s.sources, exceptions: e.exceptions };
}

/** 'CC0', 'CC0 1.0', 'cc0-1.0', 'Public Domain Dedication', 'CC0 1.0 Universal' → 'CC0-1.0'; còn lại giữ nguyên (đã gọn). */
export function normalizeLicense(text: string): string {
  const t = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (/^cc0\b|cc0[ -]?1\.0|creative commons zero|public domain dedication/.test(t)) return 'CC0-1.0';
  return text.trim();
}

export function checkLicense(
  meta: SourceMeta,
  kind: string,
  cfg: { sources: Cc0Source[]; exceptions: { assetUrl: string }[] },
): LicenseResult {
  let host: string;
  try {
    const u = new URL(meta.url);
    if (u.protocol !== 'https:') return { ok: false, code: 'ERR-AST-01', message: `nguồn phải là HTTPS: ${meta.url}` };
    host = u.hostname.toLowerCase();
  } catch {
    return { ok: false, code: 'ERR-AST-01', message: `URL nguồn không hợp lệ: ${meta.url}` };
  }
  const source = cfg.sources.find((s) => host === s.domain || host.endsWith(`.${s.domain}`));
  if (!source) return { ok: false, code: 'ERR-AST-01', message: `miền ${host} không có trong danh sách nguồn CC0` };
  if (!source.contentKinds.includes(kind))
    return { ok: false, code: 'ERR-AST-01', message: `nguồn ${source.name} không được duyệt cho loại ${kind}` };
  const license = normalizeLicense(meta.license);
  if (license === 'CC0-1.0') return { ok: true, license, source, exception: false };
  if (cfg.exceptions.some((e) => e.assetUrl === meta.url)) return { ok: true, license, source, exception: true };
  return {
    ok: false,
    code: 'ERR-AST-02',
    message: `license "${meta.license}" không phải CC0 và không có trong danh sách ngoại lệ Huy duyệt`,
  };
}
