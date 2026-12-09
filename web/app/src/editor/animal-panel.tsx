// Editor động vật SCR-CHR-02 (UIUX-03 WF-CHR-02; FR-CHR-43: chọn loài, chọn vùng/vẽ vùng mới, số lượng, tính cách,
// thanh ngân sách nhân vật tier Vừa; FR-CHR-44 áp nóng; FR-CBT-28 khi bật săn; ERR-CHR-05). T-0086.
// Lệch CR-15: animal/1 chỉ có spawn.count + around/radiusM → "số lượng" một số, vùng quy về tâm + bán kính tương đương.
import { useEffect, useState } from 'react';

import { characterUsage, ptr, spawnFromPolygon } from '@gamestudio/web-shared';

import { CombatFields } from './combat-fields.js';
import { NumField, SelectField, TextField } from './fields.js';
import { slug } from './npc-panel.js';
import { useEditorCtx } from './use-editor.js';

interface Animal {
  id: string;
  species: string;
  family: string;
  temperament?: string;
  herd?: boolean;
  spawn?: { count: number; around: [number, number]; radiusM?: number };
}
const FAMILIES = [
  ['gia_cam', 'Gia cầm'],
  ['thu4_nho', 'Thú nhỏ'],
  ['thu4_lon', 'Thú lớn'],
  ['chim', 'Chim'],
  ['ca', 'Cá'],
] as const;
const TEMPER = [
  ['than_thien', 'Thân thiện'],
  ['nhut_nhat', 'Nhút nhát'],
  ['tho_o', 'Thờ ơ'],
  ['hung_du', 'Hung dữ (khi bật chiến đấu)'],
] as const;

export function AnimalPanel({ focus, onDrawRegion }: { focus?: string; onDrawRegion(): void }) {
  const { core, s } = useEditorCtx();
  const files = Object.keys(s.doc)
    .filter((f) => f.startsWith('entities/animals/'))
    .sort();
  const [file, setFile] = useState<string | undefined>(focus ?? files[0]);
  useEffect(() => {
    if (focus) setFile(focus);
  }, [focus]);
  const a = file ? (s.doc[file] as Animal | undefined) : undefined;
  const regions =
    (s.doc['world.json'] as { regions?: { id: string; polygon: [number, number][] }[] } | undefined)?.regions ?? [];
  const hunting = Boolean(
    (
      s.doc['game.json'] as
        { features?: { hunting?: { enabled?: boolean }; combat?: { enabled?: boolean } } } | undefined
    )?.features?.hunting?.enabled,
  );
  const use = characterUsage(s.doc);
  const pct = Math.min(100, Math.round((use.animals / Math.max(1, use.limitAnimals)) * 100));
  const set = (key: string, v: unknown, label: string) =>
    file && core.apply([{ op: v === undefined ? 'remove' : 'add', path: ptr(file, key), value: v } as never], label);
  const spawn = a?.spawn ?? { count: 5, around: [0, 0] as [number, number], radiusM: 10 };
  const add = () => {
    const name = window.prompt('Loài (vd. Gà)');
    if (!name) return;
    let id = slug(name);
    while (`entities/animals/${id}.json` in s.doc) id = `${id}-2`;
    const f = `entities/animals/${id}.json`;
    core.apply(
      [
        {
          op: 'add',
          path: ptr(f),
          value: {
            id,
            species: name,
            family: 'gia_cam',
            temperament: 'nhut_nhat',
            herd: true,
            spawn: { count: 5, around: [0, 0], radiusM: 10 },
          },
        },
      ],
      `Thêm đàn ${name}`,
    );
    setFile(f);
  };
  const byFamily = FAMILIES.map(
    ([k, l]) => [l, files.filter((f) => (s.doc[f] as Animal).family === k)] as const,
  ).filter(([, fs]) => fs.length > 0);
  return (
    <div className="panel animals">
      <div className={use.animals > use.limitAnimals ? 'budget over' : 'budget'} aria-label="Ngân sách nhân vật">
        Ngân sách thú tier Vừa <progress max={100} value={pct} /> {use.animals}/{use.limitAnimals}
        {use.animals > use.limitAnimals &&
          ` · Số nhân vật vượt ngân sách tier Vừa (${use.animals}/${use.limitAnimals}).`}
      </div>
      {!s.readonly && <button onClick={add}>+ Thêm đàn</button>}
      {files.length === 0 && (
        <p className="muted">Game chưa có động vật. Bấm "+ Thêm đàn" hoặc nhắn cho AI "thêm đàn gà ở sân".</p>
      )}
      <ul className="tree">
        {byFamily.map(([l, fs]) => (
          <li key={l}>
            {l} ({fs.length})
            <ul>
              {fs.map((f) => (
                <li key={f} className={f === file ? 'on' : ''}>
                  <button className="link" onClick={() => setFile(f)}>
                    {(s.doc[f] as Animal).species} · {(s.doc[f] as Animal).spawn?.count ?? 0} con
                  </button>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {a && file && (
        <fieldset disabled={s.readonly}>
          <TextField label="Loài" value={a.species} onCommit={(v) => v && set('species', v, `Đổi loài ${a.species}`)} />
          <SelectField
            label="Họ"
            value={a.family as (typeof FAMILIES)[number][0]}
            options={FAMILIES}
            onCommit={(v) => v && set('family', v, `Họ ${a.species}`)}
          />
          <NumField
            label="Số lượng"
            value={spawn.count}
            min={0}
            max={200}
            onCommit={(v) => set('spawn', { ...spawn, count: v ?? 0 }, `Số lượng ${a.species}`)}
          />
          <div className="row">
            <SelectField
              label="Vùng"
              value={undefined}
              empty="Chọn vùng…"
              options={regions.map((r) => [r.id, r.id] as const)}
              onCommit={(id) => {
                const r = regions.find((x) => x.id === id);
                if (r) set('spawn', { ...spawn, ...spawnFromPolygon(r.polygon) }, `Vùng ${a.species}: ${id}`);
              }}
            />
            <button type="button" className="ghost" onClick={onDrawRegion}>
              Vẽ vùng mới
            </button>
          </div>
          <p className="muted">
            Tâm {spawn.around.join(', ')} · bán kính {spawn.radiusM ?? '—'} m
          </p>
          <SelectField
            label="Tính cách"
            value={a.temperament as (typeof TEMPER)[number][0] | undefined}
            options={TEMPER}
            onCommit={(v) => set('temperament', v, `Tính cách ${a.species}`)}
          />
          <label>
            <input
              type="checkbox"
              checked={a.herd === true}
              onChange={(e) => set('herd', e.target.checked, `Đàn ${a.species}`)}
            />{' '}
            Đi theo đàn
          </label>
          {hunting && <CombatFields file={file} />}
        </fieldset>
      )}
    </div>
  );
}
