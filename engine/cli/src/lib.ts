// @gamestudio/cli/lib: phần thư viện dùng chung với Web Studio (T-0077; PSC-WEB-19, PSC-WEB-20: api tính bước cũ và
// tiến độ bằng ĐÚNG mã của `engine status`/`build --stale`, không chạy job). Không có tác dụng phụ khi import.
export { planStaleFs, type PlanStaleFsOptions, type StalePlan } from './orchestrator/stale.js';
export { briefStatus, checkEngineVersion } from './build-cmd/guards.js';
export { ENGINE_VERSION } from './engine-version.js';
