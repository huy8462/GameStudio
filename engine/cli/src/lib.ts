// @gamestudio/cli/lib: phần thư viện dùng chung với Web Studio (T-0077, T-0079; PSC-WEB-19, 20: api tính bước cũ và
// tiến độ bằng ĐÚNG mã của `engine status`/`build --stale`; worker tìm gói packager để xem trước). Không có tác dụng phụ.
import { join } from 'node:path';

import { StepCache } from './orchestrator/cache.js';
import { readCacheIndex } from './orchestrator/cache-index.js';

export { planStaleFs, type PlanStaleFsOptions, type StalePlan } from './orchestrator/stale.js';
export { briefStatus, checkEngineVersion } from './build-cmd/guards.js';
export { ENGINE_VERSION } from './engine-version.js';
export { impactFor } from './data-version/impact-for.js';
// W4 (T-0092): kiểm gói nhập bằng ĐÚNG logic `engine import` (FR-WEB-66, PSC-WEB-22), không ghi gì.
export { readSource, type SourceFile, type Problem } from './import/unpack.js';
export { checkImport, engineAssetOf, isAssetMeta, provenanceKeyOf, type ImportReport } from './import/checks.js';

/** Thư mục đầu ra packager mới nhất (gói chơi được: manifest.json + dữ liệu zone) trong build/, hoặc null. */
export function packagerOutDir(buildDir: string): string | null {
  const e = [...readCacheIndex(buildDir)].reverse().find((x) => x.step === 'packager');
  return e ? new StepCache(join(buildDir, 'cache')).outDir('packager', e.inputHash) : null;
}

/** Đã có lần chạy thành công của bước (và zone, nếu nêu) trong chỉ mục cache build/ chưa (T-0096: bỏ bake cần bake cũ). */
export function hasCachedStep(buildDir: string, step: string, zone?: string): boolean {
  return readCacheIndex(buildDir).some((e) => e.step === step && (zone === undefined || e.zone === zone));
}
