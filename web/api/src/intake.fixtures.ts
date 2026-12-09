// Dữ liệu trả lời giả của cầu nối (chép từ engine/cli/src/new-game/new-game.test.ts; web không import engine/intake/src).
export const DESC =
  'Làng chài ven biển miền Trung, phong cách low-poly sáng. Góc nhìn thứ ba. Chiều hoàng hôn mùa hè. Người chơi là cô bé bán cá, đi chợ, giúp ngư dân kéo lưới và nhặt vỏ sò. Có mèo và hải âu.';
const fs = (value: unknown, evidence: string[]) => ({ value, status: 'tu_mo_ta', evidence });
export const ANALYSIS = {
  fields: {
    title: fs('Làng chài hoàng hôn', ['Làng chài ven biển']),
    genre: fs('khám phá', ['đi chợ']),
    camera: fs('third_person', ['Góc nhìn thứ ba']),
    'setting.place': fs('làng chài ven biển miền Trung', ['Làng chài ven biển miền Trung']),
    'setting.era': fs('hiện đại', ['Làng chài']),
    'setting.season': fs('he', ['mùa hè']),
    'setting.timeOfDay': fs(['hoang_hon'], ['Chiều hoàng hôn']),
    artStyle: fs('low-poly sáng', ['phong cách low-poly sáng']),
    coreLoop: fs(['đi chợ', 'kéo lưới', 'nhặt vỏ sò'], ['đi chợ, giúp ngư dân kéo lưới và nhặt vỏ sò']),
    player: fs('cô bé bán cá', ['cô bé bán cá']),
    animals: fs(
      [
        { species: 'mèo', count: 3 },
        { species: 'hải âu', count: 8 },
      ],
      ['Có mèo và hải âu'],
    ),
  },
};
export const CLARIFY = {
  questions: [
    {
      field: 'scale',
      text: 'Rộng cỡ nào?',
      choices: [
        { id: 'nho', label: '0,25 km²', value: { zones: 1, areaKm2: 0.25 } },
        { id: 'vua', label: '1 km²', value: { zones: 4, areaKm2: 1 } },
      ],
    },
  ],
};
export const BRIEF = {
  title: 'Làng chài hoàng hôn',
  sourceRef: 'intake:x',
  genre: 'Khám phá',
  camera: 'third_person',
  setting: { place: 'Làng chài miền Trung', era: 'hiện đại', season: 'hè', timeOfDay: ['hoàng hôn'], realPlace: false },
  artStyle: { summary: 'Low-poly sáng', refs: [] },
  coreLoop: ['Đi chợ', 'Kéo lưới', 'Nhặt vỏ sò'],
  player: 'Cô bé bán cá',
  npcs: [{ name: 'Ông Ba', role: 'ngư dân', count: 1 }],
  animals: [
    { species: 'mèo', count: 3 },
    { species: 'hải âu', count: 8 },
  ],
  features: { combat: false, hunting: false, dialogueMode: 'static' },
  scale: { zones: 1, areaKm2: 0.25 },
  highRiskAssets: [],
  assumptions: [],
  suggestions: [],
};
