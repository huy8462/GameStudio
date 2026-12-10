// Bảng lỗi Web Studio (MOD-WEB-02, DTO-WEB-01; SRS-08 ERR-WEB-01…13) và lỗi cầu nối cục bộ ERR-BRG-* (CR-13, ADR-035).
// messageVi là câu hiển thị; tham số <...> thay bằng params khi định dạng.

export interface ErrorDef {
  http: number;
  messageVi: string;
}

export const ERRORS = {
  'ERR-WEB-01': { http: 403, messageVi: 'Tài khoản chưa được mời vào GameStudio. Hãy liên hệ quản trị.' },
  'ERR-WEB-02': { http: 403, messageVi: 'Tài khoản đang bị khoá.' },
  'ERR-WEB-03': { http: 401, messageVi: 'Phiên đăng nhập đã hết hạn.' },
  'ERR-WEB-04': { http: 403, messageVi: 'Bạn không có quyền thực hiện thao tác này.' },
  'ERR-WEB-05': { http: 429, messageVi: 'Đã hết hạn mức <loai>. Liên hệ quản trị để nâng.' },
  'ERR-WEB-06': { http: 423, messageVi: 'Game đang được <ten> sửa.' },
  'ERR-WEB-07': { http: 409, messageVi: 'Dữ liệu đã thay đổi, hãy tải lại.' },
  'ERR-WEB-08': { http: 422, messageVi: 'Dữ liệu chưa hợp lệ: <truong>.' },
  'ERR-WEB-09': { http: 410, messageVi: 'Link không còn hiệu lực.' },
  'ERR-WEB-10': { http: 422, messageVi: 'Còn <n> asset thiếu nguồn gốc.' },
  'ERR-WEB-11': { http: 202, messageVi: 'Máy build đang bảo trì, job sẽ chạy khi sẵn sàng.' },
  'ERR-WEB-12': { http: 413, messageVi: 'Tệp không hợp lệ.' },
  // W4 (T-0092): SRS-08 v1.2.
  'ERR-WEB-14': { http: 422, messageVi: 'Không nhập được gói: <lyDo>.' },
  'ERR-WEB-13': {
    http: 409,
    messageVi: 'Không thể khoá hoặc hạ vai trò quản trị cuối cùng hay chính bạn.',
  },
  // Không có trong SRS-08: lỗi chung khi không tìm thấy (không lộ sự tồn tại, PSC-WEB-02) và yêu cầu sai.
  'ERR-GEN-404': { http: 404, messageVi: 'Không tìm thấy.' },
  'ERR-GEN-400': { http: 400, messageVi: 'Yêu cầu không hợp lệ: <chiTiet>.' },
  'ERR-GEN-429': { http: 429, messageVi: 'Thao tác quá nhanh, thử lại sau <giay> giây.' },
  'ERR-GEN-500': { http: 500, messageVi: 'Lỗi máy chủ. Mã yêu cầu: <requestId>.' },
  // Tiếp nhận qua cầu nối (CR-13): lời gọi Claude Code chờ trình duyệt chuyển tới cầu nối.
  'ERR-INT-07': { http: 409, messageVi: 'Đề xuất đã cũ so với dữ liệu hiện tại.' },
  'ERR-INT-08': { http: 409, messageVi: 'Brief chưa ở bước chờ xác nhận.' },
  'ERR-BRG-01': { http: 503, messageVi: 'Chưa kết nối cầu nối Claude Code trên máy này.' },
  'ERR-BRG-02': { http: 503, messageVi: 'Claude Code chưa cài hoặc chưa đăng nhập trên máy này.' },
  'ERR-BRG-03': { http: 422, messageVi: 'Kết quả từ Claude Code không đúng định dạng: <chiTiet>.' },
  'ERR-BRG-04': { http: 409, messageVi: 'Kết quả không khớp lời gọi đang chờ.' },
  // W3 (T-0083): câu nguyên văn SRS-03, SRS-05, SRS-07.
  'ERR-AST-08': { http: 422, messageVi: 'Hãy chọn hoặc nhập lý do từ chối.' },
  'ERR-CHR-05': { http: 200, messageVi: 'Số nhân vật vượt ngân sách tier Vừa (<n>/<gioiHan>).' },
  'ERR-DLG-08': { http: 422, messageVi: 'Kịch bản hội thoại có lỗi ở nút <nut>.' },
} as const satisfies Record<string, ErrorDef>;

export type ErrorCode = keyof typeof ERRORS;

/** DTO-WEB-01. */
export interface ApiError {
  error: { code: ErrorCode; message: string; params?: Record<string, unknown>; field?: string; requestId?: string };
}

export function formatMessage(code: ErrorCode, params: Record<string, unknown> = {}): string {
  return ERRORS[code].messageVi.replace(/<(\w+)>/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

export class AppError extends Error {
  readonly http: number;
  constructor(
    readonly code: ErrorCode,
    readonly params: Record<string, unknown> = {},
    readonly field?: string,
  ) {
    super(formatMessage(code, params));
    this.http = ERRORS[code].http;
  }
}
