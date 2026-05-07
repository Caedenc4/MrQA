import { useEffect, useState } from 'react';
import { useApp } from '../state/store';
import type { Session, SessionLogEntry } from '../state/types';
import { api, type ApiMappingMode } from '../api/client';

export function Sessions() {
  const { activeProject, state, dispatch, startSession: startRealSession } = useApp();
  const [prompt, setPrompt] = useState('Map all flows in the Settings area');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [modes, setModes] = useState<ApiMappingMode[]>([]);
  const [mode, setMode] = useState<string>('');

  useEffect(() => {
    api.listMappingModes().then(setModes).catch(() => setModes([]));
  }, []);

  useEffect(() => {
    setMode(activeProject.mappingMode || 'playwright');
  }, [activeProject.id, activeProject.mappingMode]);

  const selected = activeProject.sessions.find((s) => s.id === state.selectedSessionId) ?? activeProject.sessions[0] ?? null;

  async function startSession() {
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setErr(null);
    try {
      await startRealSession(prompt.trim(), { mode });
      setPrompt('');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="content no-pad" style={{ display: 'grid', gridTemplateColumns: '320px 1fr', height: '100%', overflow: 'hidden' }}>
      <div className="ses-list">
        <div className="ses-newrun">
          <label className="label">Start a new mapping run</label>
          <textarea
            className="textarea"
            placeholder='e.g. "Map the entire app" or "Focus on billing and checkout"'
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
          <select
            className="input"
            value={mode}
            onChange={(e) => setMode(e.target.value)}
            style={{ marginTop: 8, width: '100%', fontSize: 12 }}
          >
            {modes.length === 0 && <option value="playwright">Playwright explore</option>}
            {modes.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
          <button className="btn btn-primary" onClick={startSession} disabled={busy} style={{ marginTop: 8, width: '100%', justifyContent: 'center' }}>
            {busy ? 'Starting…' : `Run agent on ${activeProject.url || 'project URL'} →`}
          </button>
          {err && (
            <div style={{ marginTop: 8, fontSize: 12, color: 'var(--danger)', padding: 8, border: '1px solid var(--danger)' }}>{err}</div>
          )}
        </div>

        <div style={{ padding: '8px 16px', fontSize: 11, color: 'var(--text-faint)', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 600 }}>
          History
        </div>

        {activeProject.sessions.length === 0 && (
          <div style={{ padding: 24, color: 'var(--text-faint)', fontSize: 13 }}>No sessions yet.</div>
        )}

        {activeProject.sessions.map((s) => (
          <button
            key={s.id}
            className={`ses-item ${selected?.id === s.id ? 'sel' : ''}`}
            onClick={() => dispatch({ type: 'SELECT_SESSION', id: s.id })}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <span className={`tag ${s.status === 'running' ? 'info' : s.status === 'completed' ? 'success' : 'warn'}`}>{s.status}</span>
              <span style={{ fontSize: 11, color: 'var(--text-faint)' }}>{relTime(s.startedAt)}</span>
            </div>
            <div style={{ fontSize: 13, fontWeight: 500, lineHeight: 1.4 }}>{s.prompt}</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-faint)', marginTop: 4 }}>
              {s.workflowsFound} workflows · {s.parallel} parallel
            </div>
          </button>
        ))}
      </div>

      <div style={{ overflowY: 'auto', padding: 24 }}>
        {selected ? <SessionDetail session={selected} /> : (
          <div style={{ color: 'var(--text-faint)', textAlign: 'center', marginTop: 80 }}>Select or start a session.</div>
        )}
      </div>

      <style>{`
        .ses-list { background: var(--bg-elev); border-right: 1px solid var(--border); overflow-y: auto; display: flex; flex-direction: column; }
        .ses-newrun { padding: 16px; border-bottom: 1px solid var(--border); }
        .ses-item { display: block; width: 100%; text-align: left; padding: 12px 16px; border-top: 1px solid var(--border); }
        .ses-item:hover { background: var(--bg-hover); }
        .ses-item.sel { background: rgba(124, 92, 255, 0.12); }
      `}</style>
    </div>
  );
}

function SessionDetail({ session }: { session: Session }) {
  const elapsed = (session.completedAt ?? Date.now()) - session.startedAt;
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, marginBottom: 16 }}>
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 600 }}>{session.prompt}</h2>
          <div style={{ fontSize: 12.5, color: 'var(--text-faint)', marginTop: 4 }}>
            Started {relTime(session.startedAt)} · {Math.round(elapsed / 1000)}s elapsed
          </div>
        </div>
        <span className={`tag ${session.status === 'running' ? 'info' : 'success'}`}>{session.status}</span>
      </div>

      <div className="kpi-row">
        <div><span>Workflows found</span><strong>{session.workflowsFound}</strong></div>
        <div><span>Parallel sessions</span><strong>{session.parallel}</strong></div>
        <div><span>Log entries</span><strong>{session.log.length}</strong></div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-head"><h3>Live agent log</h3></div>
        <div className="log-stream">
          {session.log.length === 0 && (
            <div style={{ padding: 16, color: 'var(--text-faint)', fontSize: 13 }}>Waiting for events…</div>
          )}
          {session.log.map((e) => (
            <div key={e.id} className="log-row">
              <span className="log-ts">{new Date(e.ts).toLocaleTimeString()}</span>
              <span className={`tag ${tagFor(e.kind)}`}>{e.kind}</span>
              <span className="log-text">{e.text}</span>
            </div>
          ))}
        </div>
      </div>

      <style>{`
        .kpi-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
        .kpi-row > div { background: var(--bg-card); border: 1px solid var(--border); border-radius: 8px; padding: 12px 14px; }
        .kpi-row span { display: block; font-size: 10.5px; color: var(--text-faint); text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 4px; }
        .kpi-row strong { font-size: 18px; font-weight: 700; }
        .log-stream { max-height: 540px; overflow-y: auto; }
        .log-row { display: grid; grid-template-columns: 80px 110px 1fr; gap: 12px; align-items: center; padding: 8px 18px; border-top: 1px solid var(--border); font-size: 13px; }
        .log-row:first-child { border-top: none; }
        .log-ts { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 11px; color: var(--text-faint); }
        .log-text { color: var(--text); }
      `}</style>
    </div>
  );
}

function tagFor(k: SessionLogEntry['kind']) {
  switch (k) {
    case 'discovered': return 'success';
    case 'mapped': return 'violet';
    case 'exploring': case 'switching': return 'info';
    case 'error': return 'danger';
    default: return '';
  }
}

function relTime(ts: number) {
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'just now';
  if (diff < 3600_000) return `${Math.round(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`;
  return `${Math.round(diff / 86_400_000)}d ago`;
}
