// Bản đồ vùng SCR-WLD-02 (UIUX-03 WF-WLD-02; FR-WEB-25, FR-WLD-37; TXT-WLD-01; UXR-GEN-02 hỏi khi xoá vùng đang dùng).
// Nhìn từ trên: zone + vùng (world.json regions[]), vẽ đa giác (nhấp thêm đỉnh, nhấp đỉnh đầu/Enter đóng, Backspace bỏ
// đỉnh cuối, Esc huỷ), kéo đỉnh để sửa, tự cắt → viền đỏ, không lưu. T-0085.
import { useEffect, useMemo, useRef, useState } from 'react';

import { area, ptr, selfIntersects, type Pt } from '@gamestudio/web-shared';

import { useEditorCtx } from './use-editor.js';

interface Region {
  id: string;
  kind: 'spawn' | 'no_place' | 'custom';
  polygon: [number, number][];
}
const KINDS = [
  ['custom', 'Tuỳ chỉnh'],
  ['spawn', 'Xuất hiện'],
  ['no_place', 'Cấm đặt'],
] as const;
const COLOR = { custom: '#4a90d9', spawn: '#3aa55d', no_place: '#c0392b' } as const;

export function RegionMap() {
  const { core, s } = useEditorCtx();
  const world = (s.doc['world.json'] ?? {}) as {
    regions?: Region[];
    zones?: { id: string; polygon: [number, number][] }[];
  };
  const regions = world.regions ?? [];
  const [draft, setDraft] = useState<[number, number][] | null>(null);
  const [kind, setKind] = useState<Region['kind']>('custom');
  const [sel, setSel] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; i: number; poly: [number, number][] } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const box = useMemo(() => {
    const pts = [...(world.zones ?? []).flatMap((z) => z.polygon), ...regions.flatMap((r) => r.polygon)];
    if (pts.length === 0) return { x: -100, y: -100, w: 200, h: 200 };
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const x = Math.min(...xs) - 10;
    const y = Math.min(...ys) - 10;
    return { x, y, w: Math.max(...xs) + 10 - x, h: Math.max(...ys) + 10 - y };
  }, [world.zones, regions]);
  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = svg.current?.getBoundingClientRect();
    if (!r) return [0, 0];
    const round = (v: number) => Math.round(v * 10) / 10;
    return [
      round(box.x + ((e.clientX - r.left) / r.width) * box.w),
      round(box.y + ((e.clientY - r.top) / r.height) * box.h),
    ];
  };
  const bad = draft ? selfIntersects(draft as Pt[]) : false;
  const close = () => {
    if (!draft || draft.length < 3 || bad) return;
    let n = regions.length + 1;
    while (regions.some((r) => r.id === `vung-${n}`)) n++;
    const id = `vung-${n}`;
    core.apply(
      [
        {
          op: 'add',
          path: ptr('world.json', 'regions', ...(world.regions ? ['-'] : [])),
          value: world.regions ? { id, kind, polygon: draft } : [{ id, kind, polygon: draft }],
        },
      ],
      `Thêm vùng ${id}`,
    );
    setDraft(null);
    setSel(id);
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!draft) return;
      if (e.key === 'Enter') close();
      if (e.key === 'Escape') setDraft(null);
      if (e.key === 'Backspace') setDraft(draft.slice(0, -1));
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  const usedBy = (id: string) =>
    Object.entries(s.doc)
      .filter(([f, v]) => f.startsWith('entities/') && JSON.stringify(v).includes(`"region":"${id}"`))
      .map(([f]) => f);
  const remove = (r: Region) => {
    const u = usedBy(r.id);
    if (u.length > 0 && !window.confirm(`Vùng đang được ${u.join(', ')} dùng. Vẫn xoá?`)) return;
    core.apply([{ op: 'remove', path: ptr('world.json', 'regions', regions.indexOf(r)) }], `Xoá vùng ${r.id}`);
    setSel(null);
  };
  const cur = regions.find((r) => r.id === sel);
  return (
    <div className="panel regions">
      <div className="row wrap" role="toolbar" aria-label="Công cụ vùng">
        <button className={draft ? 'on' : 'ghost'} disabled={s.readonly} onClick={() => setDraft(draft ? null : [])}>
          ⬠ Vẽ đa giác
        </button>
        <select aria-label="Loại vùng" value={kind} onChange={(e) => setKind(e.target.value as Region['kind'])}>
          {KINDS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <span className="badge">⟳ Cần build</span>
      </div>
      {draft && <p className="hint">Chạm để thêm điểm · Enter xong · Esc huỷ</p>}
      {bad && <p className="alert">Vùng không được tự cắt. Hãy sửa đỉnh.</p>}
      <svg
        ref={svg}
        className="map"
        viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
        role="img"
        aria-label="Bản đồ vùng nhìn từ trên"
        onClick={(e) => draft && !s.readonly && setDraft([...draft, at(e)])}
        onPointerMove={(e) => {
          if (!drag) return;
          const poly = drag.poly.map((p, i) => (i === drag.i ? at(e) : p));
          setDrag({ ...drag, poly });
        }}
        onPointerUp={() => {
          if (!drag) return;
          const ri = regions.findIndex((x) => x.id === drag.id);
          const poly = drag.poly;
          if (ri >= 0 && !selfIntersects(poly))
            core.apply(
              [{ op: 'replace', path: ptr('world.json', 'regions', ri, 'polygon'), value: poly }],
              `Sửa đỉnh ${drag.id}`,
            );
          setDrag(null);
        }}
      >
        {(world.zones ?? []).map((z) => (
          <polygon
            key={z.id}
            points={z.polygon.map((p) => p.join(',')).join(' ')}
            fill="none"
            stroke="#999"
            strokeDasharray="2"
          />
        ))}
        {regions.map((reg) => {
          const r = drag?.id === reg.id ? { ...reg, polygon: drag.poly } : reg;
          return (
            <g key={r.id} onClick={(e) => (e.stopPropagation(), !draft && setSel(r.id))}>
              <polygon
                points={r.polygon.map((p) => p.join(',')).join(' ')}
                fill={COLOR[r.kind]}
                fillOpacity={sel === r.id ? 0.45 : 0.25}
                stroke={COLOR[r.kind]}
              />
              {sel === r.id &&
                !s.readonly &&
                r.polygon.map((p, i) => (
                  <circle
                    key={i}
                    cx={p[0]}
                    cy={p[1]}
                    r={box.w / 120}
                    className="vertex"
                    onPointerDown={(e) => (e.stopPropagation(), setDrag({ id: r.id, i, poly: [...r.polygon] }))}
                  />
                ))}
            </g>
          );
        })}
        {draft && draft.length > 0 && (
          <polyline
            points={draft.map((p) => p.join(',')).join(' ')}
            fill="none"
            stroke={bad ? '#c0392b' : '#222'}
            strokeWidth={box.w / 300}
          />
        )}
        {draft?.[0] && (
          <circle
            cx={draft[0][0]}
            cy={draft[0][1]}
            r={box.w / 100}
            fill="#222"
            onClick={(e) => (e.stopPropagation(), close())}
          />
        )}
      </svg>
      <ul className="tree">
        {KINDS.map(([k, l]) => (
          <li key={k}>
            {l} ({regions.filter((r) => r.kind === k).length})
            <ul>
              {regions
                .filter((r) => r.kind === k)
                .map((r) => (
                  <li key={r.id} className={sel === r.id ? 'on' : ''}>
                    <button className="link" onClick={() => setSel(r.id)}>
                      {r.id} · {Math.round(area(r.polygon)).toLocaleString('vi-VN')} m²
                    </button>
                  </li>
                ))}
            </ul>
          </li>
        ))}
      </ul>
      {cur && !s.readonly && (
        <div className="row">
          <select
            aria-label="Đổi loại vùng"
            value={cur.kind}
            onChange={(e) =>
              core.apply(
                [
                  {
                    op: 'replace',
                    path: ptr('world.json', 'regions', regions.indexOf(cur), 'kind'),
                    value: e.target.value,
                  },
                ],
                `Đổi loại ${cur.id}`,
              )
            }
          >
            {KINDS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <button className="ghost danger" onClick={() => remove(cur)}>
            ⌫ Xoá vùng
          </button>
        </div>
      )}
    </div>
  );
}
