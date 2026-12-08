// T-0050 (EP-WLD-09, MOD-WLD-12, PSC-WLD-13; FR-WLD-28, 30; CFG-WLD-05). Bước lighting.bake theo zone: với mỗi mốc
// timeOfDay `baked: true` (mặt trời > 0°), nướng lightmap địa hình bằng Blender Cycles CPU (bake_zone.py) có cây (LOD1
// theo instance vegetation) và đồ bố trí (glb đã bỏ nén Meshopt) làm vật che; RGBM PNG → KTX2 UASTC tuyến tính
// (ktx create). Cache theo mốc: khoá sha256(hình học zone + vật che + mốc + tham số) trong build/lighting-cache — đổi một
// mốc chỉ nướng lại mốc đó (FR-WLD-30). Đầu ra lighting/lighting.json {rect, atlasPx, M, stops:[{id, hour, file, seconds}]}.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { getIO } from '@gamestudio/asset-import';
import { dequantize } from '@gltf-transform/functions';

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../blender/bake/bake_zone.py');

export interface BakeCtx {
  zone: string | null;
  gameDir: string;
  inputs: { data: Record<string, unknown>; params: Record<string, unknown> };
  upstream: Record<string, { outDir: string }>;
  outDir: string;
  tmpDir: string;
  progress?: (pct: number, msg: string) => void;
}

export class StepDataError extends Error {
  constructor(
    message: string,
    readonly exitCode = 4,
  ) {
    super(message);
  }
}

interface Stop {
  id: string;
  hour: number;
  baked?: boolean;
  sun?: { elevation: number; azimuth: number };
}

const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const sha = (s: string | Buffer): string => createHash('sha256').update(s).digest('hex');

function zoneRect(ctx: BakeCtx): [number, number, number, number] {
  type Z = { id?: unknown; polygon?: unknown };
  const z = Object.entries(ctx.inputs.data)
    .filter(([k]) => k.startsWith('/world.json/zones'))
    .flatMap(([, v]) => (Array.isArray(v) ? (v as Z[]) : [v as Z]))
    .find((x) => typeof x === 'object' && x !== null && x.id === ctx.zone);
  if (!z || !Array.isArray(z.polygon)) throw new StepDataError(`lighting.bake: không có zone '${ctx.zone ?? ''}'`);
  const p = z.polygon as [number, number][];
  return [
    Math.min(...p.map((q) => q[0])),
    Math.min(...p.map((q) => q[1])),
    Math.max(...p.map((q) => q[0])),
    Math.max(...p.map((q) => q[1])),
  ];
}

/** Instance GSIN của vegetation → theo loài: [[x, y, z, yaw, scale]]. */
function treeInstances(vegDir: string | undefined): Map<string, number[][]> {
  const out = new Map<string, number[][]>();
  const p = vegDir ? join(vegDir, 'vegetation/vegetation.json') : '';
  if (!vegDir || !existsSync(p)) return out;
  const doc = JSON.parse(readFileSync(p, 'utf8')) as { layers: { file: string; species: string[] }[] };
  for (const l of doc.layers) {
    const bin = readFileSync(join(vegDir, 'vegetation', l.file));
    const n = bin.readUInt32LE(8);
    for (let i = 0; i < n; i++) {
      const f = (k: number): number => bin.readFloatLE(16 + i * 32 + k * 4);
      const sp = l.species[Math.round(f(7))] ?? l.species[0] ?? '';
      const list = out.get(sp) ?? [];
      list.push([f(0), f(1), f(2), f(3), f(6)].map((v) => Math.round(v * 1000) / 1000));
      out.set(sp, list);
    }
  }
  return out;
}

async function plainGlb(src: string, dst: string): Promise<void> {
  const io = await getIO();
  const doc = await io.read(src);
  await doc.transform(dequantize());
  for (const e of doc.getRoot().listExtensionsUsed()) if (e.extensionName === 'EXT_meshopt_compression') e.dispose();
  mkdirSync(dirname(dst), { recursive: true });
  writeFileSync(dst, await io.writeBinary(doc));
}

export async function run(
  ctx: BakeCtx,
): Promise<{ metrics: Record<string, number>; warnings: string[]; summary: string }> {
  const erode = ctx.upstream['terrain.erode'];
  if (!erode) throw new StepDataError('lighting.bake: thiếu upstream terrain.erode');
  const rect = zoneRect(ctx);
  const stops = ((ctx.inputs.data['/world.json/timeOfDay'] ?? []) as Stop[])
    .filter((s) => s.baked === true && (s.sun?.elevation ?? 0) > 0)
    .sort((a, b) => a.hour - b.hour || (a.id < b.id ? -1 : 1));
  // Game ghi đè tham số bằng assets/lighting/_settings.json (cùng cách bước materials; dùng cho nướng thử nhanh).
  const sp = join(ctx.gameDir, 'assets/lighting/_settings.json');
  const p0: Record<string, unknown> = {
    ...ctx.inputs.params,
    ...(existsSync(sp) ? (JSON.parse(readFileSync(sp, 'utf8')) as Record<string, unknown>) : {}),
  };
  const atlasPx = num(p0['atlasPx'], 1024);
  const samples = num(p0['samples'], 64);
  const gridStepM = num(p0['gridStepM'], 2);
  mkdirSync(ctx.tmpDir, { recursive: true });
  const hfDir = join(erode.outDir, 'hf');
  // Vật che: cây LOD1 + đồ bố trí của zone.
  const occluders: { glb: string; instances: number[][] }[] = [];
  const trees = ctx.upstream['trees'];
  for (const [sp, inst] of [...treeInstances(ctx.upstream['vegetation']?.outDir)].sort()) {
    const glb = trees ? join(trees.outDir, 'trees', sp, 'lod1.glb') : '';
    if (glb && existsSync(glb)) occluders.push({ glb, instances: inst });
  }
  const place = ctx.upstream['placement'];
  const pj = place ? join(place.outDir, 'placement/placement.json') : '';
  if (place && existsSync(pj)) {
    const doc = JSON.parse(readFileSync(pj, 'utf8')) as {
      assets: Record<string, { lod0: string }>;
      objects: { asset: string; x: number; y: number; z: number; yaw: number; scale: number; visibleIf?: string }[];
    };
    for (const [ref, f] of Object.entries(doc.assets).sort()) {
      const dst = join(ctx.tmpDir, 'occ', `${ref.replace('@', '_')}.glb`);
      await plainGlb(join(place.outDir, 'placement', f.lod0), dst);
      occluders.push({
        glb: dst,
        // T-0064: vật visibleIf hiện/ẩn lúc chơi → không nướng bóng (bóng tĩnh sẽ nằm sai khi vật ẩn).
        instances: doc.objects
          .filter((o) => o.asset === ref && !o.visibleIf)
          .map((o) => [o.x, o.y, o.z, o.yaw, o.scale]),
      });
    }
  }
  const geomKey = sha(
    JSON.stringify({ rect, atlasPx, samples, gridStepM, v: 4 }) +
      sha(readFileSync(join(hfDir, 'height.r32'))) +
      occluders.map((o) => sha(readFileSync(o.glb)) + JSON.stringify(o.instances)).join(''),
  );
  const cacheDir = join(ctx.gameDir, 'build', 'lighting-cache');
  mkdirSync(cacheDir, { recursive: true });
  const keyOf = (s: Stop): string => sha(geomKey + JSON.stringify(s.sun));
  const todo = stops.filter((s) => !existsSync(join(cacheDir, `${keyOf(s)}.ktx2`)));
  const warnings: string[] = [];
  let seconds: Record<string, number> = {};
  if (todo.length > 0) {
    ctx.progress?.(5, `nướng ${todo.length} mốc`);
    const ctxFile = join(ctx.tmpDir, 'bake.json');
    const outPng = join(ctx.tmpDir, 'png');
    writeFileSync(
      ctxFile,
      JSON.stringify({
        hf: { r32: join(hfDir, 'height.r32'), meta: JSON.parse(readFileSync(join(hfDir, 'height.meta.json'), 'utf8')) },
        rect,
        atlasPx,
        samples,
        gridStepM,
        stops: todo.map((s) => ({ id: s.id, elevation: s.sun?.elevation ?? 45, azimuth: s.sun?.azimuth ?? 180 })),
        occluders,
        out: outPng,
      }),
    );
    const blender = process.env['GS_BLENDER'] ?? 'blender';
    const p = spawnSync(
      blender,
      ['-b', '--factory-startup', '--python-exit-code', '1', '--python', SCRIPT, '--', '--ctx', ctxFile],
      {
        encoding: 'utf8',
        timeout: num(ctx.inputs.params['timeoutS'], 4 * 3600) * 1000,
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    if (p.error) throw new StepDataError(`lighting.bake: không chạy được Blender (${p.error.message})`, 5);
    const line = (p.stdout ?? '').split(/\r?\n/).find((l) => l.startsWith('GSBAKE '));
    const res = line
      ? (JSON.parse(line.slice(7)) as { ok: boolean; error?: string; seconds?: Record<string, number> })
      : undefined;
    if (!res?.ok) throw new StepDataError(`lighting.bake: ${res?.error ?? (p.stderr ?? '').slice(-400)} (ERR-WLD-06)`);
    seconds = res.seconds ?? {};
    for (const s of todo) {
      const k = spawnSync(
        process.env['GS_KTX'] ?? 'ktx',
        [
          'create',
          '--format',
          'R8G8B8A8_UNORM',
          '--assign-oetf',
          'linear',
          '--generate-mipmap',
          '--threads',
          '1',
          '--encode',
          'uastc',
          '--uastc-quality',
          '2',
          '--zstd',
          '18',
          join(outPng, `lm-${s.id}.png`),
          join(cacheDir, `${keyOf(s)}.ktx2`),
        ],
        { encoding: 'utf8' },
      );
      if (k.status !== 0) throw new StepDataError(`lighting.bake: ktx lỗi ${k.stderr ?? ''}`, 5);
    }
  }
  mkdirSync(join(ctx.outDir, 'lighting'), { recursive: true });
  const outStops = stops.map((s) => {
    copyFileSync(join(cacheDir, `${keyOf(s)}.ktx2`), join(ctx.outDir, 'lighting', `lm-${s.id}.ktx2`));
    return { id: s.id, hour: s.hour, file: `lm-${s.id}.ktx2`, seconds: seconds[s.id] ?? 0, cached: !todo.includes(s) };
  });
  if (stops.length === 0) warnings.push('không có mốc baked có mặt trời trên đường chân trời');
  writeFileSync(
    join(ctx.outDir, 'lighting/lighting.json'),
    `${JSON.stringify({ schema: 'lighting-zone/1', zone: ctx.zone, rect, atlasPx, M: 8, stops: outStops.map(({ cached: _c, seconds: _s, ...x }) => x) }, null, 2)}\n`,
  );
  ctx.progress?.(100, 'xong');
  return {
    metrics: {
      stops: stops.length,
      baked: todo.length,
      occluders: occluders.reduce((n, o) => n + o.instances.length, 0),
      ...Object.fromEntries(Object.entries(seconds).map(([k, v]) => [`s_${k}`, v])),
    },
    warnings,
    summary: `lighting.bake ${ctx.zone ?? ''}: ${stops.length} mốc (${todo.length} nướng mới), atlas ${atlasPx}²`,
  };
}
