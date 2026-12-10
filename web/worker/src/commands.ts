// Danh sách lệnh cố định theo loại job (DDD-08 §3.3 COMMANDS; PSC-WEB-03 "mảng argv cố định, không chuỗi shell";
// FR-WEB-41, FR-WEB-47). Tham số đã kiểm ở api (zone, tier) và kiểm lại ở đây trước khi đưa vào argv. T-0075.
import { TIER_IDS, type JobParams, type JobType } from '@gamestudio/web-shared';

const ZONE_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

export class UnsupportedJob extends Error {}

function zoneTier(p: JobParams): string[] {
  const a: string[] = [];
  if (p.zone !== undefined) {
    if (!ZONE_RE.test(p.zone)) throw new UnsupportedJob(`zone sai: ${p.zone}`);
    a.push('--zone', p.zone);
  }
  if (p.tier !== undefined) {
    if (!TIER_IDS.includes(p.tier)) throw new UnsupportedJob(`tier sai: ${p.tier}`);
    a.push('--tier', p.tier);
  }
  return a;
}

/** argv cho `engine` (không gồm đường dẫn chương trình). gameDir do worker tạo. */
export function commandFor(type: JobType, p: JobParams, gameDir: string): string[] {
  switch (type) {
    case 'build':
      return [
        'build',
        '--game',
        gameDir,
        '--json',
        ...(p.stale ? ['--stale'] : zoneTier(p)),
        ...(p.stale && p.tier ? zoneTier({ tier: p.tier }) : []),
        ...(p.skipBake ? ['--skip-bake'] : []),
      ];
    case 'bake':
      return ['build', '--game', gameDir, '--json', '--step', 'lighting.bake', ...zoneTier(p)];
    case 'qa':
      return ['qa', '--game', gameDir, '--visual', '--json', ...zoneTier({ ...(p.tier ? { tier: p.tier } : {}) })];
    case 'upgrade':
      return ['upgrade', '--game', gameDir, '--no-apply', '--json'];
    case 'publish':
      return ['publish', '--game', gameDir, '--json']; // W4 T-0089: QA nhẹ chạy sau trong publish.ts
    default:
      // export, purge chạy trong worker (không gọi engine); import kiểm ở api (CR-16); asset: chưa hỗ trợ (CR-16).
      throw new UnsupportedJob(`job ${type} chưa hỗ trợ`);
  }
}

/** Mã thoát engine → kết quả (STM-WEB-01): 0/1 ok, 4 (và 2, 3) lỗi dữ liệu, 130/huỷ, còn lại lỗi môi trường. */
export function outcomeOf(code: number | null, aborted: boolean): 'ok' | 'fail_data' | 'fail_env' | 'cancelled' {
  if (aborted || code === 130) return 'cancelled';
  if (code === 0 || code === 1) return 'ok';
  if (code === 2 || code === 3 || code === 4) return 'fail_data';
  return 'fail_env';
}
