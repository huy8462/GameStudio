// Gói game xuất/nhập (FR-WEB-34, 66, 67, 69; DDD-08 EP-WEB-27, 53, PSC-WEB-10, 22; DTO-WEB-17). T-0092.

export const PACKAGE_MANIFEST = 'manifest-goi.json';

/** manifest-goi.json: kiểm toàn vẹn khi nhập lại (sha256 từng tệp ngoài manifest). */
export interface PackageManifest {
  schema: 'manifest-goi/1';
  gameId: string;
  dataVersion: number;
  dataHash: string;
  engineVersion: string;
  exportedAt: string;
  files: { path: string; sha256: string; bytes: number }[];
}

export interface ImportProblem {
  code: string;
  path: string;
  message: string;
}

/** DTO-WEB-17 ImportValidateRes (rút gọn theo import/1, SCH-RTM-10). */
export interface ImportValidateRes {
  importToken: string;
  result: 'ok' | 'canNangCap' | 'chan';
  gameId: string | null;
  gameIdExists: boolean;
  hasBrief: boolean;
  counts: { zones: number; npcs: number; animals: number; assets: number };
  missingProvenance: string[];
  problems: ImportProblem[];
  expiresAt: string;
}

export interface UploadView {
  id: string;
  parts: number;
  bytes: number;
  status: 'DangTai' | 'Xong';
}

/** Phần tải lên 8 MB, tổng ≤ 2 GB (EP-WEB-27; ERR-WEB-12). */
export const UPLOAD_PART_BYTES = 8 * 1024 * 1024;
export const UPLOAD_MAX_BYTES = 2 * 1024 ** 3;
