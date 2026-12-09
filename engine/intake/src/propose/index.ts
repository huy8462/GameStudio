// MOD-INT-10, MOD-INT-11 (DDD-01): đề xuất thay đổi dữ liệu bằng lời và áp đề xuất. T-0082.
export { applyProposal, type ApplyError, type ApplyOutcome } from './apply.js';
export { nameIndex, selectContext, CONTEXT_MAX_CHARS } from './context.js';
export { ALLOWED_PREFIXES, checkOps, closure, isMajor, missingRefs, type CheckedOps } from './ops.js';
export { buildProposal } from './build.js';
export { DIALOGUE_DRAFT_SYSTEM, PROPOSE_OUTPUT_SCHEMA, PROPOSE_PROMPT_VERSION, PROPOSE_SYSTEM } from './schema.js';
export type * from './types.js';
