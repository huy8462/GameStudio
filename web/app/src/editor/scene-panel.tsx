// Editor cảnh SCR-WEB-06 (FR-WEB-21 chọn bằng nhấp/cây, FR-WEB-22 gizmo + bám đất + bám lưới, FR-WEB-23 kéo thả asset
// DaDuyet; WF-AST-02 bản gọn; UXR-AST-01). T-0085. Mọi sửa là JSON Patch trên world.json/entities (QT-WEB-04).
import { useEffect, useState } from 'react';

import { getAt, ptr } from '@gamestudio/web-shared';

import { api } from '../api.js';
import type { GizmoEvt, GridSnap, PickEvt, Tool } from '../preview/editor-bridge.js';
import { ImpactBadge, NumField } from './fields.js';
import { useEditorCtx } from './use-editor.js';

interface Placed {
  id: string;
  assetId: string;
  position: number[];
  rotation?: number[];
  scale?: number | number[];
  snap?: boolean;
}
export interface AssetItem {
  ref: string;
  name: string;
  status: string;
  kind: string;
}
type Sel = { kind: 'placed' | 'npc' | 'animal'; id: string } | null;

export const ASSET_MIME = 'application/x-gs-asset';

export function ScenePanel({ onOpen }: { onOpen(tab: 'npc' | 'dong-vat', id: string): void }) {
  const { core, s, bridge, gameId } = useEditorCtx();
  const [sel, setSel] = useState<Sel>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [ground, setGround] = useState(true);
  const [grid, setGrid] = useState<GridSnap>(0);
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [q, setQ] = useState('');
  const world = (s.doc['world.json'] ?? {}) as { placedObjects?: Placed[] };
  const placed = world.placedObjects ?? [];
  const npcs = Object.keys(s.doc).filter((f) => f.startsWith('entities/npc/'));
  const animals = Object.keys(s.doc).filter((f) => f.startsWith('entities/animals/'));

  useEffect(() => {
    api<{ items: AssetItem[] }>('GET', `/api/games/${encodeURIComponent(gameId)}/assets`).then(
      (r) => setAssets(r.items),
      () => undefined,
    );
  }, [gameId]);
  useEffect(
    () => bridge?.setTool(s.readonly ? 'none' : tool, { ground, grid }),
    [bridge, tool, ground, grid, s.readonly],
  );
  useEffect(() => {
    if (!bridge) return;
    const off1 = bridge.on('pick', (d) => {
      const e = d as PickEvt & { kind?: 'placed' | 'npc' | 'animal' };
      setSel(e.objectId ? { kind: e.kind ?? 'placed', id: e.objectId } : null);
    });
    const off2 = bridge.on('gizmo', (d) => {
      const g = d as GizmoEvt;
      if (!g.done) return;
      const i = placed.findIndex((p) => p.id === g.pointer); // player gửi id vật đặt
      if (i >= 0)
        core.apply(
          [
            {
              op: 'add',
              path: ptr('world.json', 'placedObjects', i, g.kind),
              value: g.value.map((x) => Math.round(x * 100) / 100),
            },
          ],
          `Sửa ${placed[i]?.id}: ${g.kind}`,
        );
    });
    return () => (off1(), off2());
  }, [bridge, placed]);
  useEffect(() => bridge?.highlight(sel?.id ?? null), [bridge, sel]);

  const idx = sel?.kind === 'placed' ? placed.findIndex((p) => p.id === sel.id) : -1;
  const cur = idx >= 0 ? placed[idx] : undefined;
  const setVec = (key: 'position' | 'rotation', axis: number, v: number | undefined) => {
    if (!cur) return;
    const base = [
      ...((getAt(s.doc, ptr('world.json', 'placedObjects', idx, key)) as number[] | undefined) ?? [0, 0, 0]),
    ];
    base[axis] = v ?? 0;
    core.apply([{ op: 'add', path: ptr('world.json', 'placedObjects', idx, key), value: base }], `Sửa ${cur.id}`);
  };
  const remove = () =>
    cur &&
    (core.apply([{ op: 'remove', path: ptr('world.json', 'placedObjects', idx) }], `Xoá ${cur.id}`), setSel(null));
  const shown = assets.filter((a) => !q || a.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="panel scene">
      <div className="row wrap" role="toolbar" aria-label="Công cụ cảnh">
        {(['select', 'move', 'rotate', 'scale'] as const).map((t) => (
          <button key={t} className={tool === t ? 'on' : 'ghost'} disabled={s.readonly} onClick={() => setTool(t)}>
            {{ select: '↖ Chọn', move: '✥ Di chuyển', rotate: '⟳ Xoay', scale: '⤢ Co giãn' }[t]}
          </button>
        ))}
        <label>
          <input type="checkbox" checked={ground} onChange={(e) => setGround(e.target.checked)} /> Bám mặt đất
        </label>
        <select aria-label="Bám lưới" value={grid} onChange={(e) => setGrid(Number(e.target.value) as GridSnap)}>
          <option value={0}>Không bám lưới</option>
          <option value={0.5}>Lưới 0,5 m</option>
          <option value={1}>Lưới 1 m</option>
          <option value={5}>Lưới 5 m</option>
        </select>
      </div>
      <details open>
        <summary>Cây đối tượng</summary>
        <ul className="tree">
          <li>
            Vật đặt ({placed.length}) <ImpactBadge runtime={false} />
            <ul>
              {placed.map((p) => (
                <li key={p.id} className={sel?.id === p.id ? 'on' : ''}>
                  <button className="link" onClick={() => setSel({ kind: 'placed', id: p.id })}>
                    {p.id} · {p.assetId}
                  </button>
                </li>
              ))}
            </ul>
          </li>
          <li>
            NPC ({npcs.length}) <ImpactBadge runtime />
            <ul>
              {npcs.map((f) => (
                <li key={f}>
                  <button className="link" onClick={() => onOpen('npc', f)}>
                    {String((s.doc[f] as { name?: string }).name ?? f)}
                  </button>
                </li>
              ))}
            </ul>
          </li>
          <li>
            Động vật ({animals.length}) <ImpactBadge runtime />
            <ul>
              {animals.map((f) => (
                <li key={f}>
                  <button className="link" onClick={() => onOpen('dong-vat', f)}>
                    {String((s.doc[f] as { species?: string }).species ?? f)}
                  </button>
                </li>
              ))}
            </ul>
          </li>
        </ul>
      </details>
      {cur && (
        <fieldset className="props" disabled={s.readonly}>
          <legend>
            {cur.id} {core.needsBuildOf('world.json') && <span className="badge">⟳ Cần build</span>}
          </legend>
          <div className="row">
            {['X', 'Y', 'Z'].map((a, i) => (
              <NumField key={a} label={a} value={cur.position[i]} onCommit={(v) => setVec('position', i, v)} />
            ))}
          </div>
          <NumField
            label="Xoay (độ)"
            value={cur.rotation?.[0]}
            min={-360}
            max={360}
            onCommit={(v) => setVec('rotation', 0, v)}
          />
          <NumField
            label="Co giãn"
            value={typeof cur.scale === 'number' ? cur.scale : undefined}
            min={0.01}
            max={100}
            onCommit={(v) =>
              core.apply(
                [
                  {
                    op: v === undefined ? 'remove' : 'add',
                    path: ptr('world.json', 'placedObjects', idx, 'scale'),
                    value: v,
                  } as never,
                ],
                `Co giãn ${cur.id}`,
              )
            }
          />
          <button className="ghost danger" onClick={remove}>
            Xoá vật
          </button>
        </fieldset>
      )}
      <details open>
        <summary>Asset (kéo thả vào khung xem trước)</summary>
        <input aria-label="Tìm asset" placeholder="Tìm asset" value={q} onChange={(e) => setQ(e.target.value)} />
        {shown.length === 0 && <p className="muted">Chưa có asset. Asset đã duyệt sẽ hiện ở đây.</p>}
        <div className="asset-grid">
          {shown.map((a) => {
            const ok = a.status === 'DaDuyet' && !s.readonly;
            return (
              <div
                key={a.ref}
                className={ok ? 'asset' : 'asset off'}
                draggable={ok}
                title={ok ? a.ref : 'Cần duyệt trước khi dùng.'}
                onDragStart={(e) => e.dataTransfer.setData(ASSET_MIME, a.ref)}
              >
                {a.name}
                {!ok && <small> · Chờ duyệt</small>}
              </div>
            );
          })}
        </div>
      </details>
    </div>
  );
}

/** Thả asset vào cảnh: id duy nhất, bám đất (snap), proxy chờ build (FR-WEB-23, PSC-WEB-13). */
export function placeAsset(
  doc: Record<string, unknown>,
  ref: string,
  pos: [number, number, number],
): { op: 'add'; path: string; value: Placed } {
  const base = (ref.split(':')[1] ?? 'vat').split('@')[0] ?? 'vat';
  const used = new Set(
    ((doc['world.json'] as { placedObjects?: Placed[] } | undefined)?.placedObjects ?? []).map((p) => p.id),
  );
  let n = 1;
  while (used.has(`${base}-${n}`)) n++;
  const r = (x: number) => Math.round(x * 100) / 100;
  return {
    op: 'add',
    path: ptr('world.json', 'placedObjects', '-'),
    value: { id: `${base}-${n}`, assetId: ref, position: [r(pos[0]), 0, r(pos[2])], snap: true },
  };
}
