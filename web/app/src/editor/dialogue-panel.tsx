// Editor hội thoại SCR-DLG-01 (UIUX-03 WF-DLG-01; FR-DLG-29 cây thoại sửa bằng form + lỗi dialogue.check trên nút
// (ERR-DLG-08), FR-DLG-31 "Nhờ AI viết nháp" → thẻ đề xuất, chỉ lưu khi Duyệt; UXR-DLG-01). T-0087.
// ADR-035: hội thoại chỉ kịch bản tĩnh → tab Hồ sơ AI / Thử nói chuyện ẩn, thay bằng một dòng (OIU-DLG-01, CR-15).
import { useEffect, useState } from 'react';

import { ptr, type ProposalView, type RelayResult } from '@gamestudio/web-shared';

import { api } from '../api.js';
import { runOnBridge } from '../bridge.js';
import { ProposalCard } from './proposal-card.js';
import { TextField } from './fields.js';
import { order, type Issue, type Node, type Tree } from './dialogue-tree.js';
import { useEditorCtx } from './use-editor.js';

export function DialoguePanel({ npcFile }: { npcFile?: string }) {
  const { core, s, gameId } = useEditorCtx();
  const npcs = Object.keys(s.doc)
    .filter((f) => f.startsWith('entities/npc/'))
    .sort();
  const [npc, setNpc] = useState<string | undefined>(npcFile ?? npcs[0]);
  const [sel, setSel] = useState<string | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [ask, setAsk] = useState('');
  const [draft, setDraft] = useState<ProposalView | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    if (npcFile) setNpc(npcFile);
  }, [npcFile]);
  const n = npc ? (s.doc[npc] as { id: string; name: string; dialogue?: string } | undefined) : undefined;
  const file = n?.dialogue ? `dialogue/${n.dialogue}.json` : undefined;
  const tree = file ? (s.doc[file] as Tree | undefined) : undefined;
  const base = `/api/games/${encodeURIComponent(gameId)}`;
  useEffect(() => {
    if (!tree) return setIssues([]);
    const h = window.setTimeout(() => {
      api<{ issues: Issue[] }>('POST', `${base}/dialogue/check`, { dialogue: tree }).then(
        (r) => setIssues(r.issues),
        () => undefined,
      );
    }, 500);
    return () => window.clearTimeout(h);
  }, [tree]);
  const create = () => {
    if (!n || !npc) return;
    const f = `dialogue/${n.id}.json`;
    core.apply(
      [
        {
          op: 'add',
          path: ptr(f),
          value: {
            id: n.id,
            npc: n.id,
            start: [{ node: 'chao' }],
            nodes: { chao: { speaker: n.name, text: 'Xin chào.' } },
          },
        },
        { op: 'add', path: ptr(npc, 'dialogue'), value: n.id },
      ],
      `Tạo cây thoại ${n.name}`,
    );
    setSel('chao');
  };
  const setNode = (id: string, node: Node | undefined, label: string) =>
    file && core.apply([{ op: node ? 'add' : 'remove', path: ptr(file, 'nodes', id), value: node } as never], label);
  const addNode = () => {
    if (!tree || !file) return;
    let i = Object.keys(tree.nodes).length + 1;
    while (`nut-${i}` in tree.nodes) i++;
    setNode(`nut-${i}`, { speaker: n?.name ?? 'NPC', text: '…' }, 'Thêm nút');
    setSel(`nut-${i}`);
  };
  const aiDraft = async () => {
    if (!n) return;
    setMsg('');
    try {
      const st = await api<{ pending: Parameters<typeof runOnBridge>[0]; relayId: string }>(
        'POST',
        `${base}/dialogue/draft`,
        { npc: n.id, text: ask },
      );
      const res: RelayResult = await runOnBridge(st.pending);
      setDraft(await api<ProposalView>('POST', `${base}/dialogue/draft/${st.relayId}/relay`, res));
      setAsk('');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const node = sel && tree ? tree.nodes[sel] : undefined;
  const ids = tree ? Object.keys(tree.nodes) : [];
  return (
    <div className="panel dialogue">
      <select aria-label="NPC" value={npc ?? ''} onChange={(e) => (setNpc(e.target.value), setSel(null))}>
        {npcs.map((f) => (
          <option key={f} value={f}>
            {(s.doc[f] as { name: string }).name}
          </option>
        ))}
      </select>
      <p className="muted">Hội thoại AI đang tắt (ADR-035): NPC chỉ nói theo kịch bản tĩnh.</p>
      {!tree && n && (
        <div className="empty">
          <p>NPC này chưa có lời thoại.</p>
          {!s.readonly && <button onClick={create}>Tạo cây thoại</button>}
        </div>
      )}
      {!s.readonly && n && (
        <div className="row">
          <input
            aria-label="Mô tả cho AI"
            placeholder="Mô tả ngắn để AI viết nháp"
            value={ask}
            onChange={(e) => setAsk(e.target.value)}
          />
          <button disabled={ask.trim().length < 3} onClick={() => void aiDraft()} title="tính vào hạn mức AI">
            ✨ Nhờ AI viết nháp
          </button>
        </div>
      )}
      {msg && <p className="alert">{msg}</p>}
      {draft && <ProposalCard id={draft.id} initial={draft} />}
      {tree && (
        <>
          <div className="row">
            <strong>Kịch bản</strong>
            {!s.readonly && (
              <button className="ghost" onClick={addNode}>
                + Nút
              </button>
            )}
            <span className={issues.length ? 'alert' : 'ok'}>
              {issues.length ? `✕ ${issues.length} lỗi` : '✓ Không lỗi'}
            </span>
          </div>
          <ul className="tree dlg">
            {order(tree).map(({ id, depth }) => {
              const bad = issues.filter((i) => i.node === id);
              return (
                <li
                  key={id}
                  style={{ marginLeft: depth * 12 }}
                  className={`${sel === id ? 'on' : ''} ${bad.length ? 'bad' : ''}`}
                >
                  <button className="link" onClick={() => setSel(id)}>
                    ({id}) {tree.nodes[id]?.text.slice(0, 40)}
                  </button>
                  {bad.map((b, i) => (
                    <small key={i} className="alert">
                      {' '}
                      ✕ {b.message}
                    </small>
                  ))}
                </li>
              );
            })}
          </ul>
          {issues
            .filter((i) => !i.node)
            .map((i, k) => (
              <p key={k} className="alert">
                {i.message}
              </p>
            ))}
        </>
      )}
      {node && sel && file && (
        <fieldset disabled={s.readonly}>
          <legend>Nút {sel}</legend>
          <TextField
            label="Người nói"
            value={node.speaker}
            max={40}
            onCommit={(v) => v && setNode(sel, { ...node, speaker: v }, 'Người nói')}
          />
          <label className="field">
            <span>Lời</span>
            <textarea
              maxLength={300}
              defaultValue={node.text}
              key={`${sel}-${node.text}`}
              onBlur={(e) =>
                e.target.value &&
                e.target.value !== node.text &&
                setNode(sel, { ...node, text: e.target.value }, 'Sửa lời')
              }
            />
          </label>
          <label className="field">
            <span>Tiếp</span>
            <select
              value={node.next ?? ''}
              onChange={(e) => {
                const { next: _n, ...rest } = node;
                setNode(sel, e.target.value ? { ...rest, next: e.target.value } : rest, 'Nút tiếp');
              }}
            >
              <option value="">(không)</option>
              <option value="end">Kết thúc</option>
              {ids
                .filter((x) => x !== sel)
                .map((x) => (
                  <option key={x}>{x}</option>
                ))}
            </select>
          </label>
          <h5>Lựa chọn</h5>
          {(node.choices ?? []).map((c, i) => (
            <div key={i} className="row wrap">
              <TextField
                label="Câu"
                value={c.text}
                max={80}
                onCommit={(v) =>
                  setNode(
                    sel,
                    { ...node, choices: (node.choices ?? []).map((x, j) => (j === i ? { ...x, text: v } : x)) },
                    'Sửa lựa chọn',
                  )
                }
              />
              <TextField
                label="Điều kiện"
                value={c.if}
                onCommit={(v) =>
                  setNode(
                    sel,
                    {
                      ...node,
                      choices: (node.choices ?? []).map((x, j) =>
                        j === i ? (v ? { ...x, if: v } : { text: x.text, next: x.next }) : x,
                      ),
                    },
                    'Điều kiện',
                  )
                }
              />
              <select
                aria-label="Tới nút"
                value={c.next}
                onChange={(e) =>
                  setNode(
                    sel,
                    {
                      ...node,
                      choices: (node.choices ?? []).map((x, j) => (j === i ? { ...x, next: e.target.value } : x)),
                    },
                    'Đích lựa chọn',
                  )
                }
              >
                <option value="end">Kết thúc</option>
                {ids.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <button
                type="button"
                className="ghost"
                aria-label="Xoá lựa chọn"
                onClick={() =>
                  setNode(sel, { ...node, choices: (node.choices ?? []).filter((_, j) => j !== i) }, 'Xoá lựa chọn')
                }
              >
                ✕
              </button>
            </div>
          ))}
          {(node.choices?.length ?? 0) < 4 && (
            <button
              type="button"
              className="ghost"
              onClick={() =>
                setNode(
                  sel,
                  { ...node, choices: [...(node.choices ?? []), { text: 'Vâng', next: 'end' }] },
                  'Thêm lựa chọn',
                )
              }
            >
              + Lựa chọn
            </button>
          )}
          {!tree?.start.some((x) => x.node === sel) && (
            <button
              type="button"
              className="ghost danger"
              onClick={() => (setNode(sel, undefined, `Xoá nút ${sel}`), setSel(null))}
            >
              Xoá nút
            </button>
          )}
        </fieldset>
      )}
    </div>
  );
}
