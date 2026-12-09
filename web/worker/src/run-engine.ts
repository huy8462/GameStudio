// Chạy đúng một tiến trình con `engine <lệnh> --json` (DDD-08 §3.3 runEngine; PSC-WEB-03 bước 3): không shell, đọc dòng
// tiến độ ở stderr "[bước@zone] pct% …", dòng JSON cuối ở stdout là báo cáo. Huỷ: SIGTERM, sau 20 s SIGKILL. T-0075.
import { spawn } from 'node:child_process';

import type { JobStepProgress } from '@gamestudio/web-shared';

export interface EngineRun {
  code: number | null;
  aborted: boolean;
  report: unknown;
  /** 20 dòng stderr cuối (lỗi cho người dùng; không có nội dung bí mật). */
  tail: string[];
}

const PROGRESS = /^\[([^@\]]+)@([^\]]+)\]\s+(\d{1,3})%/;

export function parseProgress(line: string): JobStepProgress | null {
  const m = PROGRESS.exec(line);
  if (!m) return null;
  const pct = Math.min(100, Number(m[3]));
  return { step: m[1] ?? '', zone: m[2] === '-' ? null : (m[2] ?? null), state: pct >= 100 ? 'xong' : 'chay', pct };
}

export interface RunOpts {
  /** Chương trình (node) và tham số đầu (đường dẫn engine/cli/dist/main.js). */
  bin: string[];
  argv: string[];
  cwd: string;
  signal: AbortSignal;
  onProgress: (p: JobStepProgress) => void;
  killAfterMs?: number;
  env?: NodeJS.ProcessEnv;
}

export function runEngine(o: RunOpts): Promise<EngineRun> {
  return new Promise((resolve) => {
    const [cmd, ...pre] = o.bin;
    const child = spawn(cmd ?? 'node', [...pre, ...o.argv], {
      cwd: o.cwd,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: o.env ?? process.env,
    });
    let out = '';
    let errBuf = '';
    const tail: string[] = [];
    let aborted = false;
    let killer: NodeJS.Timeout | undefined;
    const onAbort = () => {
      aborted = true;
      child.kill('SIGTERM');
      killer = setTimeout(() => child.kill('SIGKILL'), o.killAfterMs ?? 20_000);
    };
    if (o.signal.aborted) onAbort();
    else o.signal.addEventListener('abort', onAbort, { once: true });
    child.stdout.setEncoding('utf8').on('data', (c: string) => {
      out += c;
      if (out.length > 8 * 1024 * 1024) out = out.slice(-4 * 1024 * 1024);
    });
    child.stderr.setEncoding('utf8').on('data', (c: string) => {
      errBuf += c;
      let i: number;
      while ((i = errBuf.indexOf('\n')) >= 0) {
        const line = errBuf.slice(0, i).trimEnd();
        errBuf = errBuf.slice(i + 1);
        const p = parseProgress(line);
        if (p) o.onProgress(p);
        else if (line) {
          tail.push(line.slice(0, 300));
          if (tail.length > 20) tail.shift();
        }
      }
    });
    child.on('error', (e) => {
      tail.push(`không chạy được engine: ${e.message}`);
    });
    child.on('close', (code) => {
      if (killer) clearTimeout(killer);
      o.signal.removeEventListener('abort', onAbort);
      const last = out.trim().split('\n').at(-1) ?? '';
      let report: unknown = null;
      try {
        report = last ? (JSON.parse(last) as unknown) : null;
      } catch {
        report = null;
      }
      resolve({ code, aborted, report, tail });
    });
  });
}
