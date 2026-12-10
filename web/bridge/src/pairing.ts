// Ghép đôi trình duyệt ↔ cầu nối (CR-13 IF-WEB-07, ADR-035 Hệ quả: "xác thực bằng mã ghép đôi").
// Mã 8 ký tự in ra cửa sổ cầu nối, sống 10 phút, sai 5 lần thì sinh mã mới. Token ghép đôi 32 byte chỉ trả một lần;
// tệp lưu chỉ giữ SHA-256 của token (không lưu token gốc).
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_TTL_MS = 10 * 60_000;
export const MAX_ATTEMPTS = 5;

export interface PairStoreFile {
  tokens: { hash: string; origin: string; createdAt: string }[];
}

const sha = (s: string): string => createHash('sha256').update(s).digest('hex');

export class Pairing {
  private code = '';
  private codeAt = 0;
  private attempts = 0;
  private tokens: PairStoreFile['tokens'] = [];

  constructor(
    private readonly file: string | null,
    private readonly now: () => number,
    private readonly onCode: (code: string) => void,
  ) {
    if (file && existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<PairStoreFile>;
      this.tokens = Array.isArray(raw.tokens) ? raw.tokens : [];
    }
    this.rotate();
  }

  /** Sinh mã mới và báo ra cửa sổ cầu nối. */
  rotate(): void {
    this.code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    this.codeAt = this.now();
    this.attempts = 0;
    this.onCode(this.code);
  }

  /** Đổi mã lấy token; sai/hết hạn → null. */
  pair(code: string, origin: string): string | null {
    if (this.now() - this.codeAt > CODE_TTL_MS) {
      this.rotate();
      return null;
    }
    const a = Buffer.from(code.trim().toUpperCase().padEnd(8).slice(0, 8));
    const ok = timingSafeEqual(a, Buffer.from(this.code));
    if (!ok) {
      if (++this.attempts >= MAX_ATTEMPTS) this.rotate();
      return null;
    }
    const token = randomBytes(32).toString('base64url');
    this.tokens.push({ hash: sha(token), origin, createdAt: new Date(this.now()).toISOString() });
    this.save();
    this.rotate();
    return token;
  }

  /** Token hợp lệ cho đúng Origin đã ghép đôi. */
  check(token: string | undefined, origin: string): boolean {
    if (!token) return false;
    const h = Buffer.from(sha(token), 'hex');
    return this.tokens.some((t) => t.origin === origin && timingSafeEqual(h, Buffer.from(t.hash, 'hex')));
  }

  /** Xoá mọi ghép đôi (lệnh `gs-bridge --unpair`). */
  clear(): void {
    this.tokens = [];
    this.save();
  }

  private save(): void {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, `${JSON.stringify({ tokens: this.tokens }, null, 2)}\n`, { mode: 0o600 });
  }
}
