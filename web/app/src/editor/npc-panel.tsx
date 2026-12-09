// Editor NPC SCR-CHR-01 (UIUX-03 WF-CHR-01; FR-CHR-42 form + vẽ tuần tra trên khung xem trước + lịch trình theo giờ,
// FR-CHR-44 áp nóng ≤ 2 s + Đặt lại seed + Tua giờ, FR-CBT-28 khối chiến đấu; UXR-CHR-01; ERR-CHR-05). T-0086.
// Sơ đồ hành vi SCR-CHR-03 hoãn (CR-15: chưa có schema đồ thị hành vi; runtime dùng lịch trình).
import { useEffect, useState } from 'react';

import { characterUsage, ptr } from '@gamestudio/web-shared';

import type { PointEvt } from '../preview/editor-bridge.js';
import { CombatFields } from './combat-fields.js';
import { NumField, SelectField, TextField } from './fields.js';
import { useEditorCtx } from './use-editor.js';

type Xz = [number, number];
interface Row {
  from: number;
  to: number;
  behavior: 'idle' | 'wander' | 'goto' | 'patrol' | 'follow';
  target?: Xz;
  path?: Xz[];
  radiusM?: number;
}
interface Npc {
  id: string;
  name: string;
  role?: string;
  model?: string;
  colors?: Record<string, string>;
  home?: Xz;
  dialogue?: string;
  schedule?: Row[];
}
const BEHAVIORS = [
  ['idle', 'Đứng yên'],
  ['wander', 'Đi dạo'],
  ['goto', 'Tới chỗ'],
  ['patrol', 'Tuần tra'],
  ['follow', 'Đi theo người chơi'],
] as const;
export const slug = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'npc';

/** Giờ chồng nhau giữa các dòng lịch trình (lỗi dưới dòng). */
export function overlaps(rows: readonly Row[]): number[] {
  const bad = new Set<number>();
  rows.forEach((a, i) => rows.forEach((b, j) => i < j && a.from < b.to && b.from < a.to && (bad.add(i), bad.add(j))));
  return [...bad];
}

export function NpcPanel({ focus, onDialogue }: { focus?: string; onDialogue(npcFile: string): void }) {
  const { core, s, bridge } = useEditorCtx();
  const files = Object.keys(s.doc)
    .filter((f) => f.startsWith('entities/npc/'))
    .sort();
  const [file, setFile] = useState<string | undefined>(focus ?? files[0]);
  const [draw, setDraw] = useState<{ row: number; kind: 'path' | 'target' } | null>(null);
  const [pts, setPts] = useState<Xz[]>([]);
  const [hour, setHour] = useState(8);
  useEffect(() => {
    if (focus) setFile(focus);
  }, [focus]);
  const npc = file ? (s.doc[file] as Npc | undefined) : undefined;
  const palette =
    (s.doc['palette.json'] as { colors?: { id: string; hex: string; name: string }[] } | undefined)?.colors ?? [];
  const combatOn = Boolean(
    (
      s.doc['game.json'] as
        { features?: { combat?: { enabled?: boolean }; hunting?: { enabled?: boolean } } } | undefined
    )?.features?.combat?.enabled,
  );
  const use = characterUsage(s.doc);
  const set = (key: string, v: unknown, label: string) =>
    file && core.apply([{ op: v === undefined ? 'remove' : 'add', path: ptr(file, key), value: v } as never], label);

  useEffect(() => {
    if (!bridge || !draw) return;
    bridge.setTool('points', { ground: true, grid: 0 });
    const off = bridge.on('point', (d) => {
      const p = d as PointEvt;
      if (!p.hit) return;
      const xz: Xz = [Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10];
      if (draw.kind === 'target') return finish([xz]);
      setPts((old) => [...old, xz]);
    });
    const k = (e: KeyboardEvent) =>
      e.key === 'Enter' ? finish(pts) : e.key === 'Escape' ? (setDraw(null), setPts([])) : undefined;
    window.addEventListener('keydown', k);
    return () => (off(), window.removeEventListener('keydown', k), bridge.setTool('select', { ground: true, grid: 0 }));
  });
  const finish = (p: Xz[]) => {
    if (!draw || !npc || !file) return;
    const rows = [...(npc.schedule ?? [])];
    const r = rows[draw.row];
    if (r && draw.kind === 'path' && p.length >= 2) rows[draw.row] = { ...r, path: p };
    if (r && draw.kind === 'target' && p[0]) rows[draw.row] = { ...r, target: p[0] };
    core.apply([{ op: 'add', path: ptr(file, 'schedule'), value: rows }], `Lịch trình ${npc.name}`);
    setDraw(null);
    setPts([]);
  };
  const add = () => {
    const name = window.prompt('Tên NPC');
    if (!name) return;
    let id = slug(name);
    while (`entities/npc/${id}.json` in s.doc) id = `${id}-2`;
    const f = `entities/npc/${id}.json`;
    core.apply([{ op: 'add', path: ptr(f), value: { id, name: name.slice(0, 40), schedule: [] } }], `Thêm NPC ${name}`);
    setFile(f);
  };
  const rows = npc?.schedule ?? [];
  const bad = overlaps(rows);
  const setRows = (r: Row[], label: string) => set('schedule', r, label);
  return (
    <div className="panel npc">
      <div className={use.humans > use.limitHumans ? 'budget over' : 'budget'}>
        Ngân sách người tier Vừa: {use.humans}/{use.limitHumans}
        {use.humans > use.limitHumans && ` · Số nhân vật vượt ngân sách tier Vừa (${use.humans}/${use.limitHumans}).`}
      </div>
      <div className="row">
        <select aria-label="Chọn NPC" value={file ?? ''} onChange={(e) => setFile(e.target.value)}>
          {files.map((f) => (
            <option key={f} value={f}>
              {(s.doc[f] as Npc).name} · {(s.doc[f] as Npc).role ?? ''}
            </option>
          ))}
        </select>
        {!s.readonly && <button onClick={add}>+ Thêm NPC</button>}
      </div>
      {!npc && (
        <p className="muted">
          Game chưa có NPC. Bấm "+ Thêm NPC" hoặc nhắn cho AI "thêm một ông lão kể chuyện ở đình".
        </p>
      )}
      {npc && file && (
        <fieldset disabled={s.readonly}>
          <TextField
            label="Tên"
            value={npc.name}
            max={40}
            onCommit={(v) => v && set('name', v, `Đổi tên ${npc.name}`)}
          />
          <TextField
            label="Vai trò"
            value={npc.role}
            max={60}
            onCommit={(v) => set('role', v || undefined, `Vai trò ${npc.name}`)}
          />
          <TextField
            label="Mô hình (asset:…@n)"
            value={npc.model}
            onCommit={(v) => set('model', v || undefined, `Mô hình ${npc.name}`)}
          />
          <div className="row wrap">
            {['ao', 'quan'].map((part) => (
              <SelectField
                key={part}
                label={part === 'ao' ? 'Áo' : 'Quần'}
                value={npc.colors?.[part]}
                empty="Mặc định"
                options={palette.map((c) => [c.hex, c.name] as const)}
                onCommit={(v) =>
                  set('colors', { ...(npc.colors ?? {}), ...(v ? { [part]: v } : {}) }, `Màu ${npc.name}`)
                }
              />
            ))}
          </div>
          <h4>Lịch trình</h4>
          <table className="schedule">
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className={bad.includes(i) ? 'bad' : ''}>
                  <td>
                    <NumField
                      label="Từ"
                      value={r.from}
                      min={0}
                      max={24}
                      onCommit={(v) =>
                        setRows(
                          rows.map((x, j) => (j === i ? { ...x, from: v ?? 0 } : x)),
                          'Giờ bắt đầu',
                        )
                      }
                    />
                  </td>
                  <td>
                    <NumField
                      label="Đến"
                      value={r.to}
                      min={0}
                      max={24}
                      onCommit={(v) =>
                        setRows(
                          rows.map((x, j) => (j === i ? { ...x, to: v ?? 0 } : x)),
                          'Giờ kết thúc',
                        )
                      }
                    />
                  </td>
                  <td>
                    <SelectField
                      label="Hoạt động"
                      value={r.behavior}
                      options={BEHAVIORS}
                      onCommit={(v) =>
                        v &&
                        setRows(
                          rows.map((x, j) => (j === i ? { ...x, behavior: v } : x)),
                          'Hoạt động',
                        )
                      }
                    />
                  </td>
                  <td>
                    {r.behavior === 'patrol' ? (
                      <button className="ghost" onClick={() => setDraw({ row: i, kind: 'path' })}>
                        Vẽ trên cảnh ({r.path?.length ?? 0} điểm)
                      </button>
                    ) : (
                      <button className="ghost" onClick={() => setDraw({ row: i, kind: 'target' })}>
                        ⌖ {r.target ? r.target.join(', ') : 'Chọn trên cảnh'}
                      </button>
                    )}
                  </td>
                  <td>
                    <button
                      className="ghost"
                      aria-label="Xoá dòng"
                      onClick={() =>
                        setRows(
                          rows.filter((_, j) => j !== i),
                          'Xoá dòng lịch trình',
                        )
                      }
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {bad.length > 0 && <p className="alert">Giờ trong lịch trình bị trùng nhau.</p>}
          <button
            className="ghost"
            onClick={() =>
              setRows(
                [
                  ...rows,
                  { from: rows.at(-1)?.to ?? 6, to: Math.min(24, (rows.at(-1)?.to ?? 6) + 4), behavior: 'wander' },
                ],
                'Thêm dòng lịch trình',
              )
            }
          >
            + Thêm dòng
          </button>
          {draw && (
            <p className="hint">Chạm để thêm điểm · Enter xong · Esc huỷ {pts.length > 0 && `(${pts.length} điểm)`}</p>
          )}
          <div className="row">
            <span>Hội thoại: {npc.dialogue ?? 'chưa có'}</span>
            <button className="ghost" onClick={() => onDialogue(file)}>
              Mở cây thoại →
            </button>
          </div>
          {combatOn && <CombatFields file={file} />}
        </fieldset>
      )}
      <div className="row">
        <button className="ghost" onClick={() => bridge?.resetSeed()}>
          ↺ Đặt lại seed
        </button>
        <label className="field">
          <span>◷ Tua giờ {hour}:00</span>
          <input
            type="range"
            min={0}
            max={23}
            value={hour}
            onChange={(e) => (setHour(Number(e.target.value)), bridge?.setHour(Number(e.target.value)))}
          />
        </label>
      </div>
    </div>
  );
}
