import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../state/store';
import { api, type ApiSnapshotSummary, type ApiSnapshotDetail } from '../api/client';

function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function Snapshots() {
  const { state } = useApp();
  const projectId = state.activeProjectId;
  const [rows, setRows] = useState<ApiSnapshotSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ApiSnapshotDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [tab, setTab] = useState<'overview' | 'html' | 'links' | 'forms' | 'images' | 'extras'>('overview');

  useEffect(() => {
    if (!projectId) return;
    setLoading(true);
    api
      .listProjectSnapshots(projectId)
      .then((r) => {
        setRows(r);
        if (r.length && !selectedId) setSelectedId(r[0].id);
      })
      .catch((e) => setErr((e as Error).message))
      .finally(() => setLoading(false));
  }, [projectId]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    api.getSnapshot(selectedId).then(setDetail).catch((e) => setErr((e as Error).message));
  }, [selectedId]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((s) => s.url.toLowerCase().includes(q) || s.title.toLowerCase().includes(q));
  }, [rows, filter]);

  if (!projectId) {
    return <div style={{ padding: 24, color: 'var(--text-dim)' }}>Select a project to see its snapshots.</div>;
  }

  const extras = detail?.extras as Record<string, unknown> | null | undefined;
  const screenshot = extras && typeof extras.screenshot === 'string' ? (extras.screenshot as string) : null;
  const fullPageShot =
    extras && typeof extras.fullPageScreenshot === 'string' ? (extras.fullPageScreenshot as string) : null;
  const palette = extras && Array.isArray(extras.palette) ? (extras.palette as Array<{ color: string; count: number }>) : null;
  const network = extras && Array.isArray(extras.network) ? (extras.network as Array<Record<string, unknown>>) : null;
  const cookies = extras && Array.isArray(extras.cookies) ? (extras.cookies as Array<Record<string, unknown>>) : null;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 16, padding: 16, height: 'calc(100vh - 56px)' }}>
      <aside style={{ border: '1px solid var(--border)', borderRadius: 6, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: 8, borderBottom: '1px solid var(--border)' }}>
          <input
            className="input"
            placeholder="Filter URL/title…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            style={{ width: '100%' }}
          />
          <div style={{ marginTop: 6, fontSize: 11, color: 'var(--text-faint)' }}>
            {loading ? 'Loading…' : `${filtered.length} of ${rows.length} snapshots`}
          </div>
        </div>
        <div style={{ overflow: 'auto', flex: 1 }}>
          {filtered.map((s) => (
            <button
              key={s.id}
              onClick={() => setSelectedId(s.id)}
              style={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                padding: '10px 12px',
                background: selectedId === s.id ? 'var(--bg-elev)' : 'transparent',
                border: 'none',
                borderBottom: '1px solid var(--border)',
                cursor: 'pointer',
                color: 'inherit',
              }}
            >
              <div style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {s.title || s.url}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-faint)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {s.url}
              </div>
              <div style={{ fontSize: 10, color: 'var(--text-faint)', marginTop: 2 }}>
                {fmtBytes(s.stats.htmlBytes)} · {s.linkCount} links · {s.formCount} forms · {s.imageCount} imgs
              </div>
            </button>
          ))}
        </div>
      </aside>
      <main style={{ border: '1px solid var(--border)', borderRadius: 6, overflow: 'auto' }}>
        {err && <div style={{ color: 'var(--danger)', padding: 12 }}>{err}</div>}
        {!detail && <div style={{ color: 'var(--text-dim)', padding: 16 }}>Select a snapshot.</div>}
        {detail && (
          <div>
            <div style={{ padding: 16, borderBottom: '1px solid var(--border)' }}>
              <h2 style={{ margin: '0 0 4px', fontSize: 16 }}>{detail.title || '(no title)'}</h2>
              <a href={detail.url} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: 'var(--accent)' }}>
                {detail.url}
              </a>
              <div style={{ fontSize: 11, color: 'var(--text-faint)', marginTop: 4 }}>
                Captured {new Date(detail.capturedAt).toLocaleString()} · {fmtBytes(detail.stats.htmlBytes)} HTML ·{' '}
                {detail.stats.domNodes} nodes · {detail.stats.interactiveCount} interactive
              </div>
            </div>
            <div style={{ display: 'flex', gap: 0, borderBottom: '1px solid var(--border)' }}>
              {(['overview', 'html', 'links', 'forms', 'images', 'extras'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  style={{
                    background: tab === t ? 'var(--bg-elev)' : 'transparent',
                    border: 'none',
                    borderBottom: tab === t ? '2px solid var(--accent)' : '2px solid transparent',
                    padding: '8px 14px',
                    cursor: 'pointer',
                    color: 'inherit',
                    fontSize: 12,
                    textTransform: 'capitalize',
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
            <div style={{ padding: 16 }}>
              {tab === 'overview' && (
                <>
                  <h3>Headings</h3>
                  <ul>
                    {detail.headings.map((h, i) => (
                      <li key={i} style={{ marginLeft: (h.level - 1) * 16 }}>
                        <span style={{ color: 'var(--text-faint)', fontSize: 11 }}>h{h.level}</span> {h.text}
                      </li>
                    ))}
                  </ul>
                  <h3>Text preview</h3>
                  <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, background: 'var(--bg-elev)', padding: 12, borderRadius: 6 }}>
                    {detail.textPreview}
                  </pre>
                </>
              )}
              {tab === 'html' && (
                <pre
                  style={{
                    fontSize: 11,
                    background: 'var(--bg-elev)',
                    padding: 12,
                    borderRadius: 6,
                    overflow: 'auto',
                    maxHeight: '70vh',
                  }}
                >
                  {detail.html}
                </pre>
              )}
              {tab === 'links' && (
                <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th align="left">Text</th>
                      <th align="left">Href</th>
                      <th align="left">Internal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.links.map((l, i) => (
                      <tr key={i} style={{ borderTop: '1px solid var(--border)' }}>
                        <td>{l.text}</td>
                        <td style={{ wordBreak: 'break-all' }}>{l.href}</td>
                        <td>{l.internal ? '✓' : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {tab === 'forms' && (
                <>
                  {detail.forms.map((f, i) => (
                    <div key={i} style={{ marginBottom: 16, border: '1px solid var(--border)', padding: 12, borderRadius: 6 }}>
                      <div style={{ fontWeight: 600, fontSize: 12 }}>
                        {f.method.toUpperCase()} {f.action}
                      </div>
                      <ul style={{ fontSize: 12, marginTop: 6 }}>
                        {f.fields.map((fd, j) => (
                          <li key={j}>
                            {fd.name} ({fd.type}) {fd.required && '*'} {fd.placeholder && `— "${fd.placeholder}"`}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </>
              )}
              {tab === 'images' && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
                  {detail.images.map((img, i) => (
                    <div key={i} style={{ border: '1px solid var(--border)', borderRadius: 6, padding: 6, fontSize: 10 }}>
                      <img
                        src={img.src}
                        alt={img.alt}
                        style={{ width: '100%', height: 100, objectFit: 'contain', background: 'var(--bg-elev)' }}
                      />
                      <div style={{ wordBreak: 'break-all', marginTop: 4 }}>{img.alt || '(no alt)'}</div>
                    </div>
                  ))}
                </div>
              )}
              {tab === 'extras' && (
                <>
                  {!extras && <div style={{ color: 'var(--text-dim)' }}>No extras captured for this snapshot.</div>}
                  {screenshot && (
                    <>
                      <h3>Viewport screenshot</h3>
                      <img
                        src={`data:image/png;base64,${screenshot}`}
                        alt="screenshot"
                        style={{ maxWidth: '100%', border: '1px solid var(--border)', borderRadius: 6 }}
                      />
                    </>
                  )}
                  {fullPageShot && (
                    <>
                      <h3>Full-page screenshot</h3>
                      <img
                        src={`data:image/png;base64,${fullPageShot}`}
                        alt="full page"
                        style={{ maxWidth: '100%', border: '1px solid var(--border)', borderRadius: 6 }}
                      />
                    </>
                  )}
                  {palette && (
                    <>
                      <h3>Color palette</h3>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {palette.map((p, i) => (
                          <div
                            key={i}
                            title={`${p.color} (${p.count})`}
                            style={{
                              width: 48,
                              height: 48,
                              background: p.color,
                              border: '1px solid var(--border)',
                              borderRadius: 4,
                            }}
                          />
                        ))}
                      </div>
                    </>
                  )}
                  {cookies && cookies.length > 0 && (
                    <>
                      <h3>Cookies ({cookies.length})</h3>
                      <pre style={{ fontSize: 11, background: 'var(--bg-elev)', padding: 8, borderRadius: 6, overflow: 'auto' }}>
                        {JSON.stringify(cookies, null, 2)}
                      </pre>
                    </>
                  )}
                  {network && network.length > 0 && (
                    <>
                      <h3>Network ({network.length})</h3>
                      <table style={{ width: '100%', fontSize: 11, borderCollapse: 'collapse' }}>
                        <thead>
                          <tr>
                            <th align="left">Method</th>
                            <th align="left">Status</th>
                            <th align="left">Type</th>
                            <th align="left">Bytes</th>
                            <th align="left">URL</th>
                          </tr>
                        </thead>
                        <tbody>
                          {network.slice(0, 200).map((n, i) => (
                            <tr key={i} style={{ borderTop: '1px solid var(--border)' }}>
                              <td>{String(n.method ?? '')}</td>
                              <td>{String(n.status ?? '')}</td>
                              <td>{String(n.resourceType ?? '')}</td>
                              <td>{String(n.sizeBytes ?? '')}</td>
                              <td style={{ wordBreak: 'break-all' }}>{String(n.url ?? '')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </>
                  )}
                  {extras && (
                    <>
                      <h3>Raw extras keys</h3>
                      <code style={{ fontSize: 11 }}>{Object.keys(extras).join(', ')}</code>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
