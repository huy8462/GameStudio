// Vòng worker (MOD-WEB-21; PSC-WEB-03; FR-WEB-40, 45; TBL-WEB-16): mỗi bản 1 khe nặng + 1 khe nhẹ; chạy `engine doctor`
// khi khởi động, không đạt thì không nhận job (ready=false); nhịp 30 s; quét job mất lease; lịch dọn (purge, outbox). T-0075.
import { monotonicFactory } from 'ulid';

import { HEAVY_JOBS, LIGHT_JOBS, type JobType } from '@gamestudio/web-shared';

import { claim, sweepExpired, upsertWorker } from './queue.js';
import { runEngine } from './run-engine.js';
import { runJob, type WorkerDeps } from './runner.js';

export interface WorkerOptions extends WorkerDeps {
  id: string;
  host: string;
  version: string;
  pollMs?: number;
  /** Bỏ chạy doctor (test). */
  skipDoctor?: boolean;
  slots?: { heavy: number; light: number };
}

const ulid = monotonicFactory();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Worker {
  private stopped = false;
  private ready = false;
  private doctor: unknown = {};
  private busy = { heavy: 0, light: 0 };
  private loops: Promise<void>[] = [];
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly o: WorkerOptions) {}

  /** FR-WEB-45: `engine doctor --role worker --json`; mã 0/1 = đạt. */
  async runDoctor(): Promise<boolean> {
    if (this.o.skipDoctor) {
      this.ready = true;
      return true;
    }
    const r = await runEngine({
      bin: this.o.engineBin,
      argv: ['doctor', '--role', 'worker', '--json'],
      cwd: this.o.workRoot,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });
    this.doctor = r.report ?? { exit: r.code, tail: r.tail.slice(-3) };
    this.ready = r.code === 0 || r.code === 1;
    return this.ready;
  }

  async beat(): Promise<void> {
    await upsertWorker(this.o.db, {
      id: this.o.id,
      host: this.o.host,
      ready: this.ready,
      doctor: this.doctor,
      slots: { ...this.busy, max: this.o.slots ?? { heavy: 1, light: 1 } },
      version: this.o.version,
    });
  }

  async start(): Promise<void> {
    await this.runDoctor();
    await this.beat();
    this.o.log({ workerId: this.o.id, ready: this.ready }, 'worker khởi động');
    this.timers.push(setInterval(() => void this.beat().catch(() => undefined), 30_000));
    this.timers.push(setInterval(() => void this.housekeeping().catch(() => undefined), 60_000));
    if (!this.ready) return; // không nhận job khi doctor không đạt
    const s = this.o.slots ?? { heavy: 1, light: 1 };
    for (let i = 0; i < s.heavy; i++) this.loops.push(this.loop('heavy', HEAVY_JOBS));
    for (let i = 0; i < s.light; i++) this.loops.push(this.loop('light', LIGHT_JOBS));
  }

  /** Chạy hết job đang chờ một lần (test, lệnh một lần). */
  async drain(): Promise<number> {
    let n = 0;
    for (;;) {
      const j = await claim(this.o.db, this.o.id, [...HEAVY_JOBS, ...LIGHT_JOBS]);
      if (!j) return n;
      await runJob(this.o, j);
      n++;
    }
  }

  private async loop(kind: 'heavy' | 'light', types: readonly JobType[]): Promise<void> {
    while (!this.stopped) {
      const j = await claim(this.o.db, this.o.id, types).catch(() => null);
      if (!j) {
        await sleep(this.o.pollMs ?? 2000);
        continue;
      }
      this.busy[kind]++;
      try {
        await runJob(this.o, j);
      } finally {
        this.busy[kind]--;
      }
    }
  }

  /** Quét lease hết hạn; tạo job purge cho game quá 30 ngày trong thùng rác; dọn outbox > 1 giờ. */
  async housekeeping(): Promise<void> {
    await sweepExpired(this.o.db);
    const due = await this.o.db.query<{ id: string; owner_id: string }>(
      `SELECT g.id, g.owner_id FROM games g WHERE g.status = 'DaXoa' AND g.deleted_at < now() - interval '30 days'
       AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.game_id = g.id AND j.type = 'purge' AND j.status IN ('Cho','DangChay'))`,
    );
    for (const g of due.rows)
      await this.o.db.query(
        `INSERT INTO jobs (id, game_id, type, params, requested_by, priority, data_version, data_hash, snapshot_ref, estimate_s)
         VALUES ($1, $2, 'purge', '{}'::jsonb, $3, 10, 0, '', '', 30)`,
        [ulid(), g.id, g.owner_id],
      );
    await this.o.db.query(`DELETE FROM events_outbox WHERE at < now() - interval '1 hour'`);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    for (const t of this.timers) clearInterval(t);
    await Promise.all(this.loops);
  }
}
