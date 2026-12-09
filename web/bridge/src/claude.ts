// Chạy Claude Code trên máy người dùng (ADR-035 mục 1–3). Binary nguyên bản, gọi bằng spawn không qua shell;
// không truyền biến môi trường khoá/token nào thêm (Claude Code tự dùng phiên đăng nhập của người dùng).
import { spawn, spawnSync } from 'node:child_process';

import type { ClaudeRun } from '@gamestudio/intake/node';

export interface ClaudeBinary {
  path: string;
  version?: string;
}

/** Tìm binary: --claude <đường dẫn> hoặc `claude` trên PATH; Windows ưu tiên claude.exe (bản cài gốc). */
export function findClaude(explicit?: string): ClaudeBinary | null {
  const candidates = explicit ? [explicit] : process.platform === 'win32' ? ['claude.exe'] : ['claude'];
  for (const c of candidates) {
    const r = spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 15_000, windowsHide: true });
    if (r.status === 0) {
      const m = /(\d+\.\d+\.\d+)/.exec(r.stdout);
      return m?.[1] ? { path: c, version: m[1] } : { path: c };
    }
  }
  return null;
}

function killTree(pid: number | undefined): void {
  if (pid === undefined) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
  else {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      /* đã thoát */
    }
  }
}

export function spawnRunner(bin: string, timeoutMs: number): ClaudeRun {
  return (args, stdin, cwd) =>
    new Promise((resolve) => {
      const child = spawn(bin, args, { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => {
        killTree(child.pid);
        resolve({ code: null, stdout, stderr: `${stderr}\n[gs-bridge] quá ${timeoutMs} ms` });
      }, timeoutMs);
      child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout += d));
      child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr += d));
      child.on('error', (e) => {
        clearTimeout(timer);
        resolve({ code: 127, stdout, stderr: e.message });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code, stdout, stderr });
      });
      child.stdin.end(stdin, 'utf8');
    });
}
