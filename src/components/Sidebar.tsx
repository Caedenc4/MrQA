import { useEffect, useState } from 'react';
import { useApp } from '../state/store';
import { useAuth } from '../state/auth';
import type { View } from '../state/types';
import { api, type ApiMappingMode } from '../api/client';

const NAV: { id: View; label: string; ico: string }[] = [
  { id: 'overview', label: 'Overview', ico: '◉' },
  { id: 'workflows', label: 'Workflows', ico: '⊟' },
  { id: 'sessions', label: 'Sessions', ico: '⟳' },
  { id: 'maps', label: 'Maps', ico: '⌬' },
  { id: 'snapshots', label: 'Snapshots', ico: '⊡' },
  { id: 'chat', label: 'Chat with agent', ico: '✻' },
  { id: 'docs', label: 'Documents', ico: '◫' },
  { id: 'settings', label: 'Settings', ico: '⚙' },
];

export function Sidebar() {
  const { state, dispatch, createProject } = useApp();
  const { user, logout } = useAuth();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('https://');
  const [mode, setMode] = useState<string>('playwright');
  const [modes, setModes] = useState<ApiMappingMode[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api.listMappingModes().then(setModes).catch(() => setModes([]));
  }, []);

  async function submitProject(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await createProject({ name: name.trim(), url: url.trim(), mappingMode: mode });
      setAdding(false);
      setName('');
      setUrl('https://');
      setMode('playwright');
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  const selectedMode = modes.find((m) => m.id === mode);

  return (
    <aside className="sidebar">
      <div className="sb-brand">
        MrQA
      </div>

      <div className="sb-section">Workspace</div>
      <div className="sb-nav">
        {NAV.map((n) => {
          const active = state.view === n.id;
          const project = state.projects.find((p) => p.id === state.activeProjectId);
          let count: number | null = null;
          if (project) {
            if (n.id === 'workflows') count = project.workflows.length;
            if (n.id === 'sessions') count = project.sessions.filter((s) => s.status === 'running').length || null;
            if (n.id === 'docs') count = project.documents.length;
          }
          return (
            <button
              key={n.id}
              className={`sb-item ${active ? 'active' : ''}`}
              onClick={() => dispatch({ type: 'SET_VIEW', view: n.id })}
            >
              <span className="ico">{n.ico}</span>
              {n.label}
              {count != null && <span className="count">{count}</span>}
            </button>
          );
        })}
      </div>

      <div className="sb-section" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>Projects</span>
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          style={{ background: 'transparent', color: 'var(--text-dim)', fontSize: 14, padding: '0 4px' }}
          aria-label="Add project"
        >
          {adding ? '×' : '+'}
        </button>
      </div>

      {adding && (
        <form onSubmit={submitProject} style={{ padding: '0 12px 8px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <input
            className="input"
            placeholder="Project name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <input
            className="input"
            placeholder="https://app.example.com"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            type="url"
            required
          />
          <select
            className="input"
            value={mode}
            onChange={(e) => setMode(e.target.value)}
            style={{ fontSize: 12 }}
          >
            {modes.length === 0 && <option value="playwright">Playwright explore (default)</option>}
            {modes.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
          {selectedMode && (
            <div style={{ fontSize: 11, color: 'var(--text-faint)', lineHeight: 1.4 }}>
              {selectedMode.description}
            </div>
          )}
          {err && <div style={{ fontSize: 11, color: 'var(--danger)' }}>{err}</div>}
          <button className="btn btn-primary" type="submit" style={{ justifyContent: 'center' }}>
            Create
          </button>
        </form>
      )}

      <div className="sb-projects">
        {state.projects.length === 0 && (
          <div style={{ padding: '8px 16px', fontSize: 12, color: 'var(--text-faint)' }}>No projects yet.</div>
        )}
        {state.projects.map((p) => (
          <button
            key={p.id}
            className={`sb-project ${p.id === state.activeProjectId ? 'active' : ''}`}
            onClick={() => dispatch({ type: 'SET_PROJECT', id: p.id })}
          >
            <span className={`swatch ${p.swatch}`} />
            {p.name}
          </button>
        ))}
      </div>

      <div className="sb-footer">
        <div className="sb-avatar">{(user?.name || user?.email || '?').slice(0, 2).toUpperCase()}</div>
        <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.2, flex: 1, minWidth: 0 }}>
          <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{user?.name || 'You'}</span>
          <span style={{ color: 'var(--text-faint)', fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {user?.email || ''}
          </span>
        </div>
        <button
          type="button"
          onClick={logout}
          style={{ background: 'transparent', color: 'var(--text-dim)', fontSize: 11, padding: '4px 6px', border: '1px solid var(--border)' }}
          title="Sign out"
        >
          ⏻
        </button>
      </div>
    </aside>
  );
}
