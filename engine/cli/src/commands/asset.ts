// T-0041 (MOD-AST-18, EP-AST-01, 04; IF-CLI-04): `engine asset import --file <glb> [--source <json>] [--evidence <tệp>]
// [--name <id>] [--cap <loại>] [--real-size x,y,z] [--high-risk] [--game <dir>] [--json]` và `engine asset check [--game]
// [--json]`. Thoát 0 xong, 4 license/chuẩn hoá lỗi (ERR-AST-01…04) hoặc kiểm provenance Fail.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkAssets, importAsset, type PaletteColor } from '@gamestudio/asset-import';
import type { Command } from 'commander';

import { systemClock } from '../clock.js';
import { EXIT } from '../exit-codes.js';
import { printHuman, printJson } from '../output.js';
import { registerAssetForge } from './asset-forge.js';
import { registerAssetReview } from './asset-review.js';
import { findVersionsFile } from './doctor.js';

const CONFIG = join(dirname(fileURLToPath(import.meta.resolve('@gamestudio/asset-import'))), '../config');

function readPalette(gameDir: string): PaletteColor[] {
  const p = join(gameDir, 'data/palette.json');
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as { colors: PaletteColor[] }).colors : [];
}

function readCaps(gameDir: string): Record<string, number> | undefined {
  const p = join(gameDir, 'data/budgets.json');
  if (!existsSync(p)) return undefined;
  return (JSON.parse(readFileSync(p, 'utf8')) as { assetCaps?: Record<string, number> }).assetCaps;
}

export function registerAsset(program: Command, setExit: (code: number) => void): void {
  const asset = program
    .command('asset')
    .description('Asset 3D: nhập CC0, sinh bằng generator, kiểm provenance (SRS-03).');
  registerAssetForge(asset, setExit, readCaps);
  registerAssetReview(asset, setExit, () => {
    const v = findVersionsFile(process.cwd());
    return v === undefined ? process.cwd() : dirname(dirname(v));
  });

  asset
    .command('import')
    .description(
      'Nhập mô hình glb/gltf CC0 đã tải kèm tệp nguồn (<tệp>.source.json: url, author, title, license, retrievedAt).',
    )
    .requiredOption('--file <path>', 'tệp .glb/.gltf')
    .option('--source <path>', 'tệp nguồn JSON (mặc định <file>.source.json)')
    .option('--evidence <path>', 'bằng chứng license (ảnh chụp trang, JSON API); mặc định tệp nguồn')
    .option('--name <id>', 'id dạng <loai>-<ten>-<bien-the>')
    .option('--cap <kind>', 'loại trần tam giác: prop-nho, prop-vua, nha, cay, nhan-vat, dong-vat', 'prop-vua')
    .option('--real-size <x,y,z>', 'kích thước thật (m)')
    .option('--high-risk', 'asset rủi ro cao (2 vòng duyệt)')
    .option('--game <dir>', 'thư mục game (mặc định thư mục hiện tại)')
    .option('--json', 'in một dòng kết quả')
    .action(
      async (o: {
        file: string;
        source?: string;
        evidence?: string;
        name?: string;
        cap: string;
        realSize?: string;
        highRisk?: boolean;
        game?: string;
        json?: boolean;
      }) => {
        const cwd = process.cwd();
        const gameDir = resolve(cwd, o.game ?? '.');
        const size = o.realSize?.split(',').map(Number);
        if (size && (size.length !== 3 || size.some((x) => !(x > 0)))) {
          printHuman('--real-size cần 3 số dương x,y,z');
          setExit(EXIT.DATA);
          return;
        }
        const caps = readCaps(gameDir);
        const r = await importAsset({
          file: resolve(cwd, o.file),
          ...(o.source ? { sourceFile: resolve(cwd, o.source) } : {}),
          ...(o.evidence ? { evidenceFile: resolve(cwd, o.evidence) } : {}),
          ...(o.name ? { name: o.name } : {}),
          ...(size ? { realSize: size as [number, number, number] } : {}),
          ...(caps ? { caps } : {}),
          assetsDir: join(gameDir, 'assets'),
          configDir: CONFIG,
          capKind: o.cap,
          palette: readPalette(gameDir),
          highRisk: o.highRisk === true,
          by: 'claude',
          nowIso: new Date(systemClock.now()).toISOString(),
        });
        if (o.json === true)
          printJson(
            r.ok
              ? {
                  ok: true,
                  assetId: r.record.id,
                  version: r.record.version,
                  status: r.record.status,
                  budgetCheck: r.record.budgetCheck,
                  files: r.record.files,
                  warnings: r.sync.warnings,
                }
              : r,
          );
        else
          printHuman(
            r.ok
              ? `Đã nhập ${r.record.id}@${r.record.version} (Nhap): LOD ${r.record.stats.lod0Tris}/${r.record.stats.lod1Tris ?? 0}/${r.record.stats.lod2Tris ?? 0} tam giác, ngân sách ${r.record.budgetCheck.result}.`
              : `Không nhập (${r.code}): ${r.message}`,
          );
        setExit(r.ok ? EXIT.OK : EXIT.DATA);
      },
    );

  asset
    .command('check')
    .description('Kiểm provenance mọi asset trong registry của game (AC-03-04).')
    .option('--game <dir>', 'thư mục game (mặc định thư mục hiện tại)')
    .option('--json', 'in một dòng kết quả')
    .action((o: { game?: string; json?: boolean }) => {
      const gameDir = resolve(process.cwd(), o.game ?? '.');
      const r = checkAssets(join(gameDir, 'assets'));
      if (o.json === true) printJson({ schema: 'asset-check/1', ...r });
      else for (const c of r.checks) printHuman(`${c.id}: ${c.result} — ${c.message}`);
      setExit(r.result === 'pass' ? EXIT.OK : EXIT.DATA);
    });
}
