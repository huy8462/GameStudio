// @gamestudio/asset-import: nhập asset 3D CC0 (MOD-AST-02…06, 17; T-0041).
export { checkAssets, resolveRef, type AssetCheck } from './check.js';
export { deltaE2000, hexToRgb, rgbToLab, labToRgb, type Lab, type Rgb } from './color.js';
export { countTris, getIO, LOD_RATIOS, makeLods, normalize } from './geometry.js';
export { checkLicense, loadLicenseConfig, normalizeLicense, type Cc0Source, type SourceMeta } from './license.js';
export { MAX_MATERIALS, syncMaterials, type PaletteColor, type SyncReport } from './material-sync.js';
export { review, reviewBatch, submit, type Decision, type ReasonCode, type ReviewResult } from './review.js';
export { importAsset, writeGlb, type ImportOptions, type ImportResult } from './pipeline.js';
export {
  budgetCheck,
  DEFAULT_CAPS,
  nextVersion,
  readRegistry,
  slug,
  writeJson,
  writeRegistry,
  type AssetRecord,
  type AssetStatus,
} from './registry.js';
