// @gamestudio/web-worker (MOD-WEB-21…25): API công khai.
export { Worker, type WorkerOptions } from './worker.js';
export { runJob, type WorkerDeps } from './runner.js';
export { claim, finish, sweepExpired, type JobRow, type SqlClient } from './queue.js';
export { commandFor, outcomeOf } from './commands.js';
export { restoreAssets } from './game-assets.js';
