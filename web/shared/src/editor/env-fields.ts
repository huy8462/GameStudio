// Form editor môi trường SCR-WLD-01 (FR-WLD-36: mặc định, min–max, đơn vị; FR-WLD-38: loại ảnh hưởng runtime/build:<bước>).
// Khai báo thuần, dùng chung SPA và test; giới hạn lấy theo schema world/1, palette/1 (engine/schema). T-0094.

export type EnvEffect = 'runtime' | `build:${string}`;
export type EnvGroup = 'dia_hinh' | 'nuoc' | 'thuc_vat' | 'bau_troi' | 'thoi_diem' | 'bang_mau';

export interface EnvField {
  /** Tệp dữ liệu + JSON Pointer trong tệp. */
  file: 'world.json' | 'palette.json';
  pointer: string;
  group: EnvGroup;
  label: string;
  kind: 'number' | 'int' | 'enum' | 'bool' | 'color';
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: readonly string[];
  default: number | string | boolean;
  effect: EnvEffect;
}

export const ENV_GROUP_VI: Record<EnvGroup, string> = {
  dia_hinh: 'Địa hình',
  nuoc: 'Nước',
  thuc_vat: 'Thực vật',
  bau_troi: 'Bầu trời',
  thoi_diem: 'Thời điểm',
  bang_mau: 'Bảng màu',
};

const HF = 'build:world.heightfield';
export const ENV_FIELDS: readonly EnvField[] = [
  {
    file: 'world.json',
    pointer: '/source',
    group: 'dia_hinh',
    label: 'Nguồn địa hình',
    kind: 'enum',
    options: ['procedural', 'real', 'mixed'],
    default: 'procedural',
    effect: 'build:world.fetch',
  },
  {
    file: 'world.json',
    pointer: '/procedural/preset',
    group: 'dia_hinh',
    label: 'Dạng địa hình',
    kind: 'enum',
    options: ['dong_bang', 'doi', 'nui', 'ven_bien', 'thung_lung', 'ant'],
    default: 'doi',
    effect: HF,
  },
  {
    file: 'world.json',
    pointer: '/procedural/maxHeight',
    group: 'dia_hinh',
    label: 'Độ cao tối đa',
    kind: 'number',
    min: 1,
    max: 400,
    step: 1,
    unit: 'm',
    default: 40,
    effect: HF,
  },
  {
    file: 'world.json',
    pointer: '/procedural/roughness',
    group: 'dia_hinh',
    label: 'Độ gồ ghề (noise)',
    kind: 'number',
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    effect: HF,
  },
  {
    file: 'world.json',
    pointer: '/heightScale',
    group: 'dia_hinh',
    label: 'Hệ số cao',
    kind: 'number',
    min: 0.1,
    max: 4,
    step: 0.1,
    unit: '×',
    default: 1,
    effect: HF,
  },
  {
    file: 'world.json',
    pointer: '/smoothing',
    group: 'dia_hinh',
    label: 'Làm mượt',
    kind: 'number',
    min: 0,
    max: 10,
    step: 1,
    unit: 'lượt',
    default: 0,
    effect: HF,
  },
  {
    file: 'world.json',
    pointer: '/erosion/iterations',
    group: 'dia_hinh',
    label: 'Xói mòn: số vòng',
    kind: 'int',
    min: 0,
    max: 200,
    step: 5,
    default: 40,
    effect: 'build:terrain.erode',
  },
  {
    file: 'world.json',
    pointer: '/erosion/strength',
    group: 'dia_hinh',
    label: 'Xói mòn: cường độ',
    kind: 'number',
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.3,
    effect: 'build:terrain.erode',
  },
  {
    file: 'world.json',
    pointer: '/water/0/level',
    group: 'nuoc',
    label: 'Mực nước (mặt nước đầu)',
    kind: 'number',
    min: -50,
    max: 200,
    step: 0.5,
    unit: 'm',
    default: 0,
    effect: 'build:water',
  },
  {
    file: 'world.json',
    pointer: '/water/0/depth',
    group: 'nuoc',
    label: 'Độ sâu',
    kind: 'number',
    min: 0,
    max: 50,
    step: 0.5,
    unit: 'm',
    default: 2,
    effect: 'build:water',
  },
  {
    file: 'world.json',
    pointer: '/vegetation/0/densityPerHa',
    group: 'thuc_vat',
    label: 'Mật độ lớp thực vật đầu',
    kind: 'number',
    min: 0,
    max: 5000,
    step: 10,
    unit: 'cây/ha',
    default: 200,
    effect: 'build:vegetation',
  },
  {
    file: 'world.json',
    pointer: '/vegetation/0/minSpacing',
    group: 'thuc_vat',
    label: 'Khoảng cách tối thiểu',
    kind: 'number',
    min: 0.5,
    max: 50,
    step: 0.5,
    unit: 'm',
    default: 4,
    effect: 'build:vegetation',
  },
  {
    file: 'world.json',
    pointer: '/weather/wind',
    group: 'bau_troi',
    label: 'Gió',
    kind: 'number',
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.2,
    effect: 'runtime',
  },
  {
    file: 'world.json',
    pointer: '/postFx/toneMapping',
    group: 'bau_troi',
    label: 'Tone mapping',
    kind: 'enum',
    options: ['aces', 'agx'],
    default: 'aces',
    effect: 'runtime',
  },
  {
    file: 'world.json',
    pointer: '/postFx/bloom',
    group: 'bau_troi',
    label: 'Bloom',
    kind: 'bool',
    default: false,
    effect: 'runtime',
  },
  {
    file: 'world.json',
    pointer: '/dayNightCycle/enabled',
    group: 'thoi_diem',
    label: 'Chu kỳ ngày đêm',
    kind: 'bool',
    default: false,
    effect: 'runtime',
  },
  {
    file: 'world.json',
    pointer: '/dayNightCycle/minutesPerDay',
    group: 'thoi_diem',
    label: 'Độ dài một ngày',
    kind: 'number',
    min: 2,
    max: 120,
    step: 1,
    unit: 'phút',
    default: 24,
    effect: 'runtime',
  },
  {
    file: 'world.json',
    pointer: '/timeOfDay/0/hour',
    group: 'thoi_diem',
    label: 'Giờ mốc đầu',
    kind: 'number',
    min: 0,
    max: 23.5,
    step: 0.5,
    unit: 'giờ',
    default: 7,
    effect: 'build:lighting.bake',
  },
];

/** Trường màu cho từng màu của palette.json (số màu 8–16 theo schema palette/1). */
export function paletteFields(palette: unknown): EnvField[] {
  const colors = (palette as { colors?: { id?: unknown; name?: unknown; hex?: unknown }[] } | undefined)?.colors;
  if (!Array.isArray(colors)) return [];
  return colors.map((c, i) => ({
    file: 'palette.json' as const,
    pointer: `/colors/${i}/hex`,
    group: 'bang_mau' as const,
    label: typeof c.name === 'string' ? c.name : String(c.id ?? i),
    kind: 'color' as const,
    default: typeof c.hex === 'string' ? c.hex : '#808080',
    effect: 'build:materials' as const,
  }));
}

/** Kiểm một giá trị theo khai báo trường; trả lý do lỗi tiếng Việt hoặc null. */
export function checkEnvValue(f: EnvField, v: unknown): string | null {
  switch (f.kind) {
    case 'number':
    case 'int':
      if (typeof v !== 'number' || !Number.isFinite(v)) return 'cần số';
      if (f.kind === 'int' && !Number.isInteger(v)) return 'cần số nguyên';
      if (f.min !== undefined && v < f.min) return `nhỏ nhất ${f.min}`;
      if (f.max !== undefined && v > f.max) return `lớn nhất ${f.max}`;
      return null;
    case 'enum':
      return typeof v === 'string' && (f.options ?? []).includes(v)
        ? null
        : `một trong ${(f.options ?? []).join(', ')}`;
    case 'bool':
      return typeof v === 'boolean' ? null : 'cần bật/tắt';
    case 'color':
      return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? null : 'màu dạng #rrggbb';
  }
}

/** Gộp ảnh hưởng của các trường đã đổi (FR-WLD-38): runtime-only → áp nóng; có build → nhãn "cần build" + danh sách bước. */
export function envImpact(changed: readonly EnvField[]): { runtimeOnly: boolean; buildSteps: string[] } {
  const steps = [...new Set(changed.filter((f) => f.effect !== 'runtime').map((f) => f.effect.slice('build:'.length)))];
  return { runtimeOnly: steps.length === 0, buildSteps: steps.sort() };
}
