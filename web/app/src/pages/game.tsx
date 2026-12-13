// Không gian làm việc game SCR-WEB-05/06 (MOD-WEB-23 workspace + panel-registry): chat trái, xem trước giữa (player Unity,
// chế độ biên tập W3), panel phải: Tiến độ, Job, Phiên bản (W2) + editor chuyên biệt W3 (FR-WEB-30: cảnh, vùng, NPC, động
// vật, hội thoại, cân bằng khi bật chiến đấu/săn, duyệt asset); W4: môi trường, kho asset, JSON thô, chia sẻ & xuất bản. Mọi editor chỉ đọc/ghi JSON dữ liệu (QT-WEB-04). T-0085.
import { useEffect, useState } from 'react';

import { api } from '../api.js';
import { AnimalPanel } from '../editor/animal-panel.js';
import { AssetLibrary } from '../editor/asset-library.js';
import { AssetReview } from '../editor/asset-review.js';
import { EnvPanel } from '../editor/env-panel.js';
import { RawJsonPanel } from '../editor/raw-json.js';
import { BalancePanel } from '../editor/balance-panel.js';
import { DialoguePanel } from '../editor/dialogue-panel.js';
import { NpcPanel } from '../editor/npc-panel.js';
import { RegionMap } from '../editor/region-map.js';
import { placeAsset, ScenePanel } from '../editor/scene-panel.js';
import { EditorTopBar } from '../editor/top-bar.js';
import { EditorContext, useEditor } from '../editor/use-editor.js';
import type { PointEvt } from '../preview/editor-bridge.js';
import { PreviewPanel } from '../preview/preview-panel.js';
import { BridgeBadge } from './bridge-panel.js';
import { ChatPane } from './chat-pane.js';
import { JobsPanel } from './jobs-panel.js';
import { ProgressPanel } from './progress-panel.js';
import { SharePublishPanel } from './share-publish.js';
import { VersionsPanel } from './versions-panel.js';

type Doc = Record<string, unknown>;
/** panel-registry (DDD-08 §3.4): {id, title, when(doc)}. */
const PANELS: readonly { id: string; title: string; when?: (d: Doc) => boolean }[] = [
  { id: 'tien-do', title: 'Tiến độ' },
  { id: 'canh', title: 'Cảnh' },
  { id: 'vung', title: 'Vùng' },
  { id: 'npc', title: 'NPC' },
  { id: 'dong-vat', title: 'Động vật' },
  { id: 'hoi-thoai', title: 'Hội thoại' },
  {
    id: 'can-bang',
    title: 'Cân bằng',
    when: (d) => {
      const f = (
        d['game.json'] as { features?: { combat?: { enabled?: boolean }; hunting?: { enabled?: boolean } } } | undefined
      )?.features;
      return Boolean(f?.combat?.enabled || f?.hunting?.enabled);
    },
  },
  { id: 'asset', title: 'Duyệt asset' },
  { id: 'moi-truong', title: 'Môi trường' },
  { id: 'kho-asset', title: 'Kho asset' },
  { id: 'json', title: 'JSON thô' },
  { id: 'xuat-ban', title: 'Chia sẻ & xuất bản' },
  { id: 'job', title: 'Job' },
  { id: 'phien-ban', title: 'Phiên bản' },
];

interface GameInfo {
  id: string;
  name: string;
  currentVersion: number;
  myPerm: string | null;
}

export function GamePage({ gameId, tab }: { gameId: string; tab?: string }) {
  const [g, setG] = useState<GameInfo | null>(null);
  const [init, setInit] = useState<{ version: number; data: Doc } | null>(null);
  const [me, setMe] = useState('');
  const [msg, setMsg] = useState('');
  const base = `/api/games/${encodeURIComponent(gameId)}`;
  useEffect(() => {
    setInit(null);
    Promise.all([
      api<GameInfo>('GET', base),
      api<{ version: number; data: Doc }>('GET', `${base}/data`),
      api<{ id: string }>('GET', '/api/me'),
    ]).then(
      ([gi, d, m]) => (setG(gi), setInit(d), setMe(m.id)),
      (e: Error) => setMsg(e.message),
    );
  }, [gameId]);
  if (!g || !init) return <p className="muted">{msg || 'Đang tải…'}</p>;
  return <Workspace key={gameId} g={g} init={init} me={me} tab={tab} />;
}

function Workspace({
  g,
  init,
  me,
  tab: initial,
}: {
  g: GameInfo;
  init: { version: number; data: Doc };
  me: string;
  tab?: string | undefined;
}) {
  const ed = useEditor(g.id, init, g.myPerm, me);
  const [tab, setTab] = useState(PANELS.find((p) => p.id === initial)?.id ?? 'tien-do');
  const [summary, setSummary] = useState<string[]>([]);
  const [focus, setFocus] = useState<{ npc?: string; animal?: string; dialogue?: string }>({});
  const panels = PANELS.filter((p) => !p.when || p.when(ed.s.doc));
  const req = { n: 0 };
  const dropAsset = (ref: string, x: number, y: number) => {
    const b = ed.bridge;
    if (!b || ed.s.readonly) return;
    const id = ++req.n;
    const off = b.on('ground', (d) => {
      const p = d as PointEvt;
      if (p.req !== id) return;
      off();
      if (!p.hit) return;
      const op = placeAsset(ed.s.doc, ref, [p.x, p.y, p.z]);
      ed.core.apply([op], `Đặt ${op.value.id}`);
      b.showProxy(op.value.id, op.value.position);
    });
    b.pickGround(x, y, id);
  };
  return (
    <EditorContext.Provider value={ed}>
      <div className="workspace w3">
        <header className="row between">
          <h2>{g.name}</h2>
          <BridgeBadge />
        </header>
        <EditorTopBar />
        <ChatPane gameId={g.id} summary={summary} onOpenAssets={() => setTab('asset')} />
        <section className="card preview-col">
          <PreviewPanel gameId={g.id} editing={ed.canEdit} onBridge={ed.setBridge} onDropAsset={dropAsset} />
        </section>
        <aside className="card side">
          <div className="tabs" role="tablist">
            {panels.map((p) => (
              <button
                key={p.id}
                role="tab"
                aria-selected={tab === p.id}
                className={tab === p.id ? 'on' : ''}
                onClick={() => setTab(p.id)}
              >
                {p.title}
              </button>
            ))}
          </div>
          {tab === 'tien-do' && <ProgressPanel gameId={g.id} canBuild={ed.canEdit} onSummary={setSummary} />}
          {tab === 'canh' && (
            <ScenePanel onOpen={(t, f) => (setFocus(t === 'npc' ? { npc: f } : { animal: f }), setTab(t))} />
          )}
          {tab === 'vung' && <RegionMap />}
          {tab === 'npc' && (
            <NpcPanel
              {...(focus.npc ? { focus: focus.npc } : {})}
              onDialogue={(f) => (setFocus({ dialogue: f }), setTab('hoi-thoai'))}
            />
          )}
          {tab === 'dong-vat' && (
            <AnimalPanel {...(focus.animal ? { focus: focus.animal } : {})} onDrawRegion={() => setTab('vung')} />
          )}
          {tab === 'hoi-thoai' && <DialoguePanel {...(focus.dialogue ? { npcFile: focus.dialogue } : {})} />}
          {tab === 'can-bang' && <BalancePanel />}
          {tab === 'asset' && <AssetReview />}
          {tab === 'moi-truong' && <EnvPanel />}
          {tab === 'kho-asset' && <AssetLibrary />}
          {tab === 'json' && <RawJsonPanel />}
          {tab === 'xuat-ban' && <SharePublishPanel gameId={g.id} isOwner={g.myPerm === 'chu'} />}
          {tab === 'job' && <JobsPanel gameId={g.id} />}
          {tab === 'phien-ban' && <VersionsPanel gameId={g.id} canEdit={ed.canEdit} />}
        </aside>
      </div>
    </EditorContext.Provider>
  );
}
