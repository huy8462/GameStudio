// @gamestudio/web-bridge: API công khai (dùng trong test và nhúng).
export { createBridgeServer, BRIDGE_VERSION, type BridgeDeps } from './server.js';
export { Pairing, CODE_TTL_MS, MAX_ATTEMPTS } from './pairing.js';
export { findClaude, spawnRunner } from './claude.js';
