// @gamestudio/intake/node: phần chỉ chạy trên Node (đọc/ghi tệp), tách khỏi '.' để web/app không kéo node:* (DDD-01 §2).
export { HANDOFF_SCHEMA, HandoffLlmClient } from './llm/handoff.js';
export { FileIntakeStore } from './file-store.js';
export {
  buildClaudeArgs,
  ClaudeCodeCliClient,
  parseClaudeOutput,
  runClaudeRequest,
  writePrompt,
  type ClaudeCliOptions,
  type ClaudeFailure,
  type ClaudeOutcome,
  type ClaudeRun,
  type ClaudeUsage,
} from './llm/claude-cli.js';
