// Nhật ký kiểm toán (FR-WEB-49, TBL-WEB-26, QT-08-02): chỉ INSERT; không ghi nội dung hội thoại, khoá hay cookie.
import { auditLog } from '../db/schema.js';
import type { AppDeps } from '../deps.js';

export interface AuditEntry {
  userId: string | null;
  action: string;
  objectType: string;
  objectId: string;
  before?: unknown;
  after?: unknown;
  ip?: string;
  requestId?: string;
}

export async function audit(d: AppDeps, e: AuditEntry): Promise<void> {
  await d.db.insert(auditLog).values({
    at: new Date(d.now()),
    userId: e.userId,
    action: e.action,
    objectType: e.objectType,
    objectId: e.objectId,
    before: e.before ?? null,
    after: e.after ?? null,
    ip: e.ip ?? null,
    requestId: e.requestId ?? null,
  });
}
