// T-0032 (MOD-CLI-05 commands/publish.ts phần chạy, PSC-CLI-03, PSC-CLI-08; FR-CLI-05, 07, 12; AC-CR01-06).
// engine publish: yêu cầu build hiện hành (không còn bước cũ) → lấy đầu ra packager mới nhất → publish/<n+1>/
// (không ghi đè bản cũ) → quét bí mật bằng gitleaks (phát hiện → xoá bản vừa tạo, thoát 4). Không đặt cờ duyệt/cổng.
// Đích poc/web chưa làm: chép lên máy chủ là gửi ra ngoài (engine/unity/dev/publish-poc.ps1, Huy chạy).
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { publishGame, type PublishJson } from '@gamestudio/packager';

import { EXIT } from '../exit-codes.js';
import { readCacheIndex } from '../orchestrator/cache-index.js';
import { StepCache } from '../orchestrator/cache.js';
import { loadGameData } from '../orchestrator/game-data.js';
import { planStaleFs } from '../orchestrator/stale.js';
import type { Clock } from '../orchestrator/types.js';
import { latestVersion } from './versions.js';

export interface PublishCommandResult {
  exit: number;
  message: string;
  dir?: string;
  publish?: PublishJson;
}

export function runPublish(o: {
  gameDir: string;
  stepsDir: string;
  clock: Clock;
  dev?: boolean;
  /** Bỏ quét bí mật (chỉ dùng trong test không có gitleaks). */
  skipSecretScan?: boolean;
  gitleaks?: string;
}): PublishCommandResult {
  const buildDir = join(o.gameDir, 'build');
  const stale = planStaleFs({ gameDir: o.gameDir, stepsDir: o.stepsDir, buildDir });
  if (!stale.ok) return { exit: EXIT.DATA, message: stale.error.message };
  if (stale.value.items.length > 0) {
    const list = stale.value.items.map((i) => i.key).join(', ');
    return { exit: EXIT.NEEDS_CONFIRM, message: `Build chưa hiện hành, chạy engine build trước (bước cũ: ${list})` };
  }
  const entry = [...readCacheIndex(buildDir)].reverse().find((e) => e.step === 'packager');
  const version = latestVersion(buildDir);
  if (!entry || !version)
    return { exit: EXIT.NEEDS_CONFIRM, message: 'Chưa có đầu ra packager: chạy engine build trước' };
  const packDir = new StepCache(join(buildDir, 'cache')).outDir('packager', entry.inputHash);

  const r = publishGame({
    packDir,
    publishRoot: join(o.gameDir, 'publish'),
    data: loadGameData(o.gameDir),
    dataVersion: version.n,
    publishedAt: new Date(o.clock.now()).toISOString(),
    ...(o.dev !== undefined ? { dev: o.dev } : {}),
  });

  if (!o.skipSecretScan) {
    const s = spawnSync(
      o.gitleaks ?? 'gitleaks',
      ['detect', '--no-git', '--source', r.dir, '--redact', '--no-banner'],
      {
        encoding: 'utf8',
      },
    );
    if (s.error) {
      rmSync(r.dir, { recursive: true, force: true });
      return { exit: EXIT.ENVIRONMENT, message: `Không chạy được gitleaks: ${s.error.message}` };
    }
    if (s.status !== 0) {
      rmSync(r.dir, { recursive: true, force: true });
      return { exit: EXIT.DATA, message: 'gitleaks phát hiện bí mật trong bản xuất bản; đã huỷ bản này' };
    }
  }
  const prev =
    r.json.previousVersion !== undefined
      ? `, so với bản ${r.json.previousVersion}: ${r.json.changes.length} thay đổi`
      : '';
  return {
    exit: EXIT.OK,
    message: `Đã xuất bản bản ${r.json.publishVersion} (dữ liệu v${r.json.dataVersion})${prev}`,
    dir: r.dir,
    publish: r.json,
  };
}
