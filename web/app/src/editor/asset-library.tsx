// Kho asset SCR-AST-02 (FR-AST-36…38): tìm asset DaDuyet của mọi game theo loại, tag, nguồn, license, ngân sách tri LOD0;
// "Dùng" ghi tham chiếu assetId@version cho game này (không chép tệp), rồi kéo vào khung xem trước để đặt. T-0093.
import { useEffect, useState } from 'react';

import { api, type ApiFailure } from '../api.js';
import { useEditorCtx } from './use-editor.js';

interface Item {
  ref: string;
  ownerGameId: string;
  ownerGameName: string;
  assetId: string;
  version: number;
  name: string;
  kind: string;
  tags: string[];
  origin: string;
  license: string;
  triLod0: number | null;
  usedBy: number;
}

export function AssetLibrary() {
  const { gameId, canEdit, isOwner } = useEditorCtx();
  const [q, setQ] = useState({ q: '', kind: '', tag: '', license: '', maxTri: '' });
  const [items, setItems] = useState<Item[]>([]);
  const [used, setUsed] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState('');
  const search = () => {
    const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== ''));
    api<{ items: Item[] }>('GET', `/api/assets?${p.toString()}`).then(
      (r) => setItems(r.items),
      (e: ApiFailure) => setMsg(e.message),
    );
  };
  useEffect(search, []);
  const use = (i: Item) =>
    api('POST', `/api/games/${encodeURIComponent(gameId)}/assets/use`, {
      ownerGameId: i.ownerGameId,
      assetId: i.assetId,
      version: i.version,
    }).then(
      () => setUsed((s) => new Set(s).add(i.ref)),
      (e: ApiFailure) => setMsg(e.message),
    );
  const deprecate = (i: Item) =>
    api('POST', `/api/assets/${i.ownerGameId}/${i.assetId}/${i.version}/deprecate`, {}).then(search, (e: ApiFailure) =>
      setMsg(e.message),
    );
  return (
    <div className="stack">
      <div className="row wrap">
        {(['q', 'kind', 'tag', 'license'] as const).map((k) => (
          <input
            key={k}
            placeholder={{ q: 'tìm', kind: 'loại', tag: 'tag', license: 'license' }[k]}
            value={q[k]}
            onChange={(e) => setQ({ ...q, [k]: e.target.value })}
          />
        ))}
        <input
          placeholder="tri tối đa"
          inputMode="numeric"
          value={q.maxTri}
          onChange={(e) => setQ({ ...q, maxTri: e.target.value })}
        />
        <button onClick={search}>Tìm</button>
      </div>
      {msg && <p className="alert">{msg}</p>}
      <ul>
        {items.map((i) => (
          <li
            key={`${i.ownerGameId}/${i.ref}`}
            draggable={canEdit && (used.has(i.ref) || i.ownerGameId === gameId)}
            onDragStart={(e) => e.dataTransfer.setData('application/x-gs-asset', i.ref)}
            className="row between"
          >
            <span>
              <strong>{i.name}</strong> <code>{i.ref}</code> · {i.kind} · {i.license} · {i.origin}
              {i.triLod0 !== null ? ` · ${i.triLod0} tri` : ''} · {i.ownerGameName}
              {i.usedBy ? ` · ${i.usedBy} game khác dùng` : ''}{' '}
              {i.tags.map((t) => (
                <span key={t} className="badge">
                  {t}
                </span>
              ))}
            </span>
            <span className="row">
              {canEdit && i.ownerGameId !== gameId && (
                <button className="ghost" disabled={used.has(i.ref)} onClick={() => void use(i)}>
                  {used.has(i.ref) ? 'Đã thêm, kéo vào cảnh' : 'Dùng'}
                </button>
              )}
              {isOwner && i.ownerGameId === gameId && (
                <button className="ghost" onClick={() => void deprecate(i)}>
                  Ngừng dùng
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
