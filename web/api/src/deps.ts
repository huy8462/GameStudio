// Phụ thuộc tiêm cho api (MOD-WEB-05): CSDL, cấu hình, OIDC, đồng hồ, sinh id. Test thay bằng PGlite + OIDC giả.
import type { Db } from './db/client.js';
import type { OidcProvider } from './oidc.js';

export interface ApiConfig {
  /** Origin công khai của Web Studio (kiểm CSRF, redirect OIDC), vd https://studio.example. */
  publicOrigin: string;
  /** Cookie Secure (tắt chỉ khi chạy http://localhost). */
  cookieSecure: boolean;
  /** Đăng nhập thử bằng email (profile studio-test, chỉ khi publicOrigin là localhost). */
  devLogin: boolean;
  /** Email quản trị đầu tiên: tạo lời mời admin khi bảng users rỗng. */
  bootstrapAdminEmail?: string;
  /** games/_template/data đã đọc (game.json, world.json, budgets.json, palette.json). */
  template: Record<string, unknown>;
  /** Địa chỉ nội bộ ai-gateway và token dịch vụ (DDD-08 §5 GS_GATEWAY_TOKEN_API). */
  gateway?: { url: string; token: string };
}

export interface AppDeps {
  db: Db;
  config: ApiConfig;
  oidc: OidcProvider | null;
  now: () => number;
  newId: () => string;
  log: { info: (o: object, msg?: string) => void; error: (o: object, msg?: string) => void };
}
