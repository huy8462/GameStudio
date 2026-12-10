// SCR-WEB-09 Chia sẻ và xuất bản (FR-WEB-34…39, 64, 65): thành viên Sửa/Xem, xuất bản (thay đổi so với bản trước, asset
// thiếu provenance, nhãn "chưa đạt" + xác nhận), link chơi thử (hạn, cần đăng nhập, cố định/mới nhất, thu hồi, chuyển
// sang bản mới), credit, xuất gói zip. Chỉ chủ game thấy phần xuất bản/link (FR-WEB-38). T-0089…T-0092.
import { useEffect, useState } from 'react';

import {
  CREDIT_GROUP_VI,
  type CreditGroup,
  type JobView,
  type LinkView,
  type PublicationView,
} from '@gamestudio/web-shared';

import { api, type ApiFailure } from '../api.js';
import { useEvents } from '../sse.js';

interface Member {
  userId: string;
  perm: string;
  name: string;
  email: string;
}
interface Preview {
  headVersion: number;
  previous: { n: number; dataVersion: number } | null;
  diff: { file: string; kind?: string; id?: string; op?: string }[];
  missingProvenance: string[];
  openPublications: number;
}

const date = (s: string | null) => (s ? new Date(s).toLocaleString('vi-VN') : 'không hạn');

export function SharePublishPanel({ gameId, isOwner }: { gameId: string; isOwner: boolean }) {
  const base = `/api/games/${encodeURIComponent(gameId)}`;
  const [members, setMembers] = useState<Member[]>([]);
  const [pubs, setPubs] = useState<PublicationView[]>([]);
  const [links, setLinks] = useState<LinkView[]>([]);
  const [pv, setPv] = useState<Preview | null>(null);
  const [exports, setExports] = useState<JobView[]>([]);
  const [email, setEmail] = useState('');
  const [perm, setPerm] = useState<'sua' | 'xem'>('xem');
  const [ttl, setTtl] = useState<string>('7');
  const [needLogin, setNeedLogin] = useState(false);
  const [mode, setMode] = useState<'coDinh' | 'moiNhat'>('coDinh');
  const [newUrl, setNewUrl] = useState('');
  const [msg, setMsg] = useState('');
  const fail = (e: unknown) => {
    const f = e as ApiFailure;
    const list = (f.params?.['list'] as string[] | undefined) ?? [];
    setMsg(`${f.message}${list.length ? ` ${list.join(', ')}` : ''}`);
  };
  const load = () => {
    api<{ items: Member[] }>('GET', `${base}/members`).then((r) => setMembers(r.items), fail);
    api<{ items: PublicationView[] }>('GET', `${base}/publications`).then((r) => setPubs(r.items), fail);
    api<JobView[]>('GET', `${base}/jobs`).then(
      (r) => setExports(r.filter((j) => j.type === 'export').slice(0, 3)),
      () => undefined,
    );
    if (isOwner) {
      api<{ items: LinkView[] }>('GET', `${base}/links`).then((r) => setLinks(r.items), fail);
      api<Preview>('GET', `${base}/publish/preview`).then(setPv, fail);
    }
  };
  useEffect(load, [gameId]);
  useEvents(gameId, (e) => {
    if (e.type === 'publication.changed' || e.type === 'members.changed' || e.type === 'job.done') load();
  });
  const act = (p: Promise<unknown>) => p.then(() => (setMsg(''), load()), fail);

  const share = async () => {
    const u = await api<{ id: string }>('GET', `/api/users/lookup?email=${encodeURIComponent(email)}`).catch(
      () => null,
    );
    if (!u) return setMsg('Không thấy người dùng đang hoạt động với email này.');
    await act(api('PUT', `${base}/members`, { members: [{ userId: u.id, perm }] }));
    setEmail('');
  };
  const latest = pubs.find((p) => !p.takenDownAt && p.confirmed);
  return (
    <div className="stack">
      {msg && <p className="alert">{msg}</p>}
      <section>
        <h3>Thành viên</h3>
        <ul>
          {members.map((m) => (
            <li key={m.userId} className="row between">
              <span>
                {m.name || m.email}{' '}
                <small className="muted">{m.perm === 'chu' ? 'Chủ game' : m.perm === 'sua' ? 'Sửa' : 'Xem'}</small>
              </span>
              {isOwner && m.perm !== 'chu' && (
                <button
                  className="ghost"
                  onClick={() =>
                    void act(api('PUT', `${base}/members`, { members: [{ userId: m.userId, perm: null }] }))
                  }
                >
                  Thu hồi
                </button>
              )}
            </li>
          ))}
        </ul>
        {isOwner && (
          <div className="row">
            <input placeholder="email người dùng" value={email} onChange={(e) => setEmail(e.target.value)} />
            <select value={perm} onChange={(e) => setPerm(e.target.value as 'sua' | 'xem')}>
              <option value="xem">Xem</option>
              <option value="sua">Sửa</option>
            </select>
            <button disabled={!email} onClick={() => void share()}>
              Chia sẻ
            </button>
          </div>
        )}
      </section>

      {isOwner && pv && (
        <section>
          <h3>Xuất bản</h3>
          <p className="muted">
            Dữ liệu v{pv.headVersion}
            {pv.previous
              ? ` · so với bản ${pv.previous.n} (v${pv.previous.dataVersion}): ${pv.diff.length} đối tượng đổi`
              : ' · bản đầu tiên'}
          </p>
          {pv.openPublications > 10 && (
            <p className="alert">Đang có {pv.openPublications} bản chưa gỡ, nên gỡ bớt bản cũ.</p>
          )}
          {pv.missingProvenance.length > 0 ? (
            <p className="alert">
              Còn {pv.missingProvenance.length} asset thiếu nguồn gốc: {pv.missingProvenance.join(', ')}
            </p>
          ) : (
            <button onClick={() => void act(api('POST', `${base}/publish`, {}))}>Xuất bản bản mới</button>
          )}
        </section>
      )}

      <section>
        <h3>Các bản đã xuất bản</h3>
        {pubs.length === 0 && <p className="muted">Chưa có.</p>}
        <ul>
          {pubs.map((p) => (
            <li key={p.id}>
              <div className="row between">
                <span>
                  Bản {p.n} · v{p.dataVersion} · {date(p.createdAt)}{' '}
                  {p.notMet && <span className="badge">chưa đạt</span>}{' '}
                  {p.takenDownAt && <span className="badge">đã gỡ: {p.takedownReason}</span>}
                </span>
                {isOwner && p.notMet && !p.confirmed && !p.takenDownAt && (
                  <button onClick={() => void act(api('POST', `/api/publications/${p.id}/confirm`))}>
                    Vẫn xuất bản
                  </button>
                )}
              </div>
              {p.notMet && (
                <small className="muted">
                  QA: {p.qa.result} {p.qa.reasons.join('; ')}
                </small>
              )}
              <details>
                <summary>Credit</summary>
                {(
                  Object.entries(p.credits) as [CreditGroup, { name: string; license: string; author?: string }[]][]
                ).map(([g, items]) => (
                  <div key={g}>
                    <strong>{CREDIT_GROUP_VI[g]}</strong>
                    <ul>
                      {items.map((c, i) => (
                        <li key={i}>
                          {c.name} {c.author ? `· ${c.author}` : ''} · {c.license}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </details>
            </li>
          ))}
        </ul>
      </section>

      {isOwner && latest && (
        <section>
          <h3>Link chơi thử</h3>
          <div className="row">
            <select value={ttl} onChange={(e) => setTtl(e.target.value)} aria-label="Hạn dùng">
              <option value="1">1 ngày</option>
              <option value="7">7 ngày</option>
              <option value="30">30 ngày</option>
              <option value="">Không hạn</option>
            </select>
            <select value={mode} onChange={(e) => setMode(e.target.value as 'coDinh' | 'moiNhat')} aria-label="Chế độ">
              <option value="coDinh">Cố định bản {latest.n}</option>
              <option value="moiNhat">Luôn bản mới nhất</option>
            </select>
            <label>
              <input type="checkbox" checked={needLogin} onChange={(e) => setNeedLogin(e.target.checked)} /> Cần đăng
              nhập
            </label>
            <button
              onClick={() =>
                void api<LinkView>('POST', `/api/publications/${latest.id}/links`, {
                  ttlDays: ttl ? Number(ttl) : null,
                  requireLogin: needLogin,
                  mode,
                }).then((l) => (setNewUrl(l.url ?? ''), load()), fail)
              }
            >
              Tạo link
            </button>
          </div>
          {newUrl && (
            <p>
              Link (chỉ hiện một lần): <code>{newUrl}</code>{' '}
              <button className="ghost" onClick={() => void navigator.clipboard.writeText(newUrl)}>
                Chép
              </button>
            </p>
          )}
          <button
            className="ghost"
            onClick={() => void act(api('POST', `${base}/links/retarget`, { publicationId: latest.id }))}
          >
            Chuyển mọi link cố định sang bản {latest.n}
          </button>
          <ul>
            {links.map((l) => (
              <li key={l.id} className="row between">
                <span>
                  …{l.tokenHint} · bản {l.publicationN} · {l.mode === 'moiNhat' ? 'mới nhất' : 'cố định'} · hết hạn{' '}
                  {date(l.expiresAt)}
                  {l.requireLogin ? ' · cần đăng nhập' : ''} {l.revokedAt && <span className="badge">đã thu hồi</span>}
                </span>
                {!l.revokedAt && (
                  <button className="ghost" onClick={() => void act(api('DELETE', `/api/links/${l.id}`))}>
                    Thu hồi
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h3>Gói game</h3>
        <button className="ghost" onClick={() => void act(api('POST', `${base}/export`))}>
          Xuất gói (.zip)
        </button>
        <ul>
          {exports.map((j) => (
            <li key={j.id}>
              v{j.dataVersion} · {j.status} {j.status === 'Xong' && <a href={`/api/jobs/${j.id}/download`}>Tải về</a>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
