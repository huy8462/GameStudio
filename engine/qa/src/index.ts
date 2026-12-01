// T-0038 (MOD-QA-01, 02): API công khai của @gamestudio/qa — visual regression qua Unity player.
export { captureViews, serve, type View } from './visual/capture.js';
export { compare, type CompareResult, DIFF_MAX, ssim, SSIM_MIN } from './visual/compare.js';
export { decodePng, encodePng, type Rgba } from './visual/png.js';
export {
  defaultViews,
  evaluateShots,
  readViews,
  runVisual,
  type VisualReport,
  type VisualViewResult,
} from './visual/run-visual.js';
export { captureTurntables, contactSheet, YAWS } from './turntable.js';
export { runBot, sameRun, type BotReport, type BotRun } from './bot.js';
