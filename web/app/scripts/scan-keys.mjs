// Quét bản build frontend không chứa khoá/bí mật (G-W1 "quét frontend không có khoá", FR-WEB-46, ADR-031/035).
// Dùng: node scripts/scan-keys.mjs <thư mục dist>. Thoát 1 khi thấy mẫu khoá; chỉ in tên tệp và tên mẫu, không in giá trị.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const PATTERNS = [
  ['anthropic', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['google-api-key', /AIza[0-9A-Za-z_-]{35}/],
  ['elevenlabs', /\b(?:xi-api-key|ELEVENLABS_API_KEY)\b\s*[:=]\s*["'][^"']{10,}/],
  ['oidc-secret', /GOCSPX-[A-Za-z0-9_-]{20,}/],
  ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['env-name', /\b(GEMINI_API_KEY|ANTHROPIC_API_KEY|OIDC_CLIENT_SECRET|GS_GATEWAY_TOKEN_[A-Z]+)\b/],
];

function* walk(dir) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

const root = process.argv[2] ?? 'dist';
let hits = 0;
let files = 0;
for (const f of walk(root)) {
  files++;
  const text = readFileSync(f, 'latin1');
  for (const [name, re] of PATTERNS)
    if (re.test(text)) {
      hits++;
      console.log(`${f.replace(/\\/g, '/')}: ${name}`);
    }
}
console.log(JSON.stringify({ files, hits }));
process.exit(hits > 0 ? 1 : 0);
