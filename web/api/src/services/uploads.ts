// Tải lên theo phần (EP-WEB-27: 8 MB/phần, ≤ 2 GB, ERR-WEB-12) vào private/tmp/uploads/<id>/. Gói nhập (FR-WEB-66). T-0092.
import { and, eq } from 'drizzle-orm';

import { AppError, UPLOAD_MAX_BYTES, UPLOAD_PART_BYTES, type UploadView } from '@gamestudio/web-shared';

import { uploads } from '../db/schema.js';
import type { AppDeps } from '../deps.js';
import type { SessionUser } from '../http/types.js';

type Row = typeof uploads.$inferSelect;
const MAX_PARTS = Math.ceil(UPLOAD_MAX_BYTES / UPLOAD_PART_BYTES);
const view = (r: Row): UploadView => ({ id: r.id, parts: r.parts, bytes: r.bytes, status: r.status });
export const uploadKey = (id: string) => `private/tmp/uploads/${id}`;

/** NFR-WEB-09 (T-0095): tối đa 3 lượt tải dở mỗi người (ghép phần cần bộ nhớ ≤ 2 GB/lượt). */
const MAX_OPEN = 3;

export async function createUpload(d: AppDeps, u: SessionUser): Promise<UploadView> {
  const open = await d.db
    .select({ id: uploads.id })
    .from(uploads)
    .where(and(eq(uploads.userId, u.id), eq(uploads.status, 'DangTai')));
  if (open.length >= MAX_OPEN) throw new AppError('ERR-GEN-429', { giay: 60 });
  const [r] = await d.db
    .insert(uploads)
    .values({ id: d.newId(), userId: u.id, createdAt: new Date(d.now()) })
    .returning();
  return view(r as Row);
}

export async function ownUpload(d: AppDeps, u: SessionUser, id: string): Promise<Row> {
  const r = (
    await d.db
      .select()
      .from(uploads)
      .where(and(eq(uploads.id, id), eq(uploads.userId, u.id)))
      .limit(1)
  )[0];
  if (!r) throw new AppError('ERR-GEN-404');
  return r;
}

export async function putPart(d: AppDeps, u: SessionUser, id: string, k: number, body: unknown): Promise<UploadView> {
  const r = await ownUpload(d, u, id);
  if (r.status !== 'DangTai') throw new AppError('ERR-GEN-400', { chiTiet: 'đã hoàn tất' });
  if (!Number.isInteger(k) || k < 0 || k >= MAX_PARTS || !Buffer.isBuffer(body) || body.length === 0)
    throw new AppError('ERR-WEB-12');
  if (body.length > UPLOAD_PART_BYTES || r.bytes + body.length > UPLOAD_MAX_BYTES) throw new AppError('ERR-WEB-12');
  await d.objects.put(`${uploadKey(id)}/${String(k).padStart(4, '0')}.part`, body);
  const [n] = await d.db
    .update(uploads)
    .set({ parts: Math.max(r.parts, k + 1), bytes: r.bytes + body.length })
    .where(eq(uploads.id, id))
    .returning();
  return view(n as Row);
}

/** Ghép các phần thành <id>.zip; thiếu phần → ERR-WEB-12. */
export async function completeUpload(d: AppDeps, u: SessionUser, id: string): Promise<UploadView> {
  const r = await ownUpload(d, u, id);
  if (r.status === 'Xong') return view(r);
  const parts: Buffer[] = [];
  for (let k = 0; k < r.parts; k++) {
    const b = await d.objects.get(`${uploadKey(id)}/${String(k).padStart(4, '0')}.part`);
    if (!b) throw new AppError('ERR-WEB-12');
    parts.push(b);
  }
  if (parts.length === 0) throw new AppError('ERR-WEB-12');
  await d.objects.put(`${uploadKey(id)}.zip`, Buffer.concat(parts));
  await d.objects.remove(uploadKey(id));
  const [n] = await d.db.update(uploads).set({ status: 'Xong' }).where(eq(uploads.id, id)).returning();
  return view(n as Row);
}
