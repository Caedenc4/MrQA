import { useState, useMemo } from 'react';
import { useApp } from '../state/store';
import { StatusTag, PlatformBadges, RoleBadges } from '../components/Badges';
import type { Workflow, WorkflowStatus, Platform } from '../state/types';

const STATUSES: (WorkflowStatus | 'all')[] = ['all', 'verified', 'mapped', 'broken', 'discovered', 'exploring'];
const PLATFORMS: (Platform | 'all')[] = ['all', 'web', 'ios', 'android'];

export function Workflows() {
  const { activeProject, state, dispatch } = useApp();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<WorkflowStatus | 'all'>('all');
  const [platform, setPlatform] = useState<Platform | 'all'>('all');

  const filtered = useMemo(() => {
    return activeProject.workflows.filter((w) => {
      if (status !== 'all' && w.status !== status) return false;
      if (platform !== 'all' && !w.platforms.includes(platform)) return false;
      if (q && !(`${w.title} ${w.area}`.toLowerCase().includes(q.toLowerCase()))) return false;
      return true;
    });
  }, [activeProject.workflows, q, status, platform]);

  const selected = activeProject.workflows.find((w) => w.id === state.selectedWorkflowId) ?? null;

  return (
    <div className="content no-pad" style={{ display: 'grid', gridTemplateColumns: selected ? '1fr 420px' : '1fr', overflow: 'hidden', height: '100%' }}>
      <div style={{ overflowY: 'auto', padding: 24 }}>
        <div className="wf-toolbar">
          <input
            className="input"
            placeholder="Search workflows…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ maxWidth: 320 }}
          />
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value as WorkflowStatus | 'all')}>
            {STATUSES.map((s) => <option key={s} value={s}>{s === 'all' ? 'All statuses' : s}</option>)}
          </select>
          <select className="select" value={platform} onChange={(e) => setPlatform(e.target.value as Platform | 'all')}>
            {PLATFORMS.map((p) => <option key={p} value={p}>{p === 'all' ? 'All platforms' : p.toUpperCase()}</option>)}
          </select>
          <span style={{ flex: 1 }} />
          <span style={{ fontSize: 12.5, color: 'var(--text-faint)' }}>{filtered.length} of {activeProject.workflows.length}</span>
        </div>

        <div className="card" style={{ marginTop: 16 }}>
          <div className="wf-table-head">
            <span>Workflow</span>
            <span>Area</span>
            <span>Platforms</span>
            <span>Roles</span>
            <span>Status</span>
            <span>Last run</span>
          </div>
          {filtered.map((w) => (
            <button
              key={w.id}
              className={`wf-row ${selected?.id === w.id ? 'sel' : ''}`}
              onClick={() => dispatch({ type: 'SELECT_WORKFLOW', id: w.id })}
            >
              <span style={{ fontWeight: 500 }}>{w.title}</span>
              <span style={{ color: 'var(--text-dim)' }}>{w.area}</span>
              <PlatformBadges platforms={w.platforms} />
              <RoleBadges roles={w.roles} />
              <StatusTag status={w.status} />
              <span style={{ color: 'var(--text-faint)', fontSize: 12 }}>{w.lastRun}</span>
            </button>
          ))}
          {filtered.length === 0 && (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-faint)' }}>No workflows match these filters.</div>
          )}
        </div>
      </div>

      {selected && <WorkflowDetail w={selected} />}

      <style>{`
        .wf-toolbar { display: flex; gap: 8px; align-items: center; }
        .wf-table-head, .wf-row {
          display: grid;
          grid-template-columns: 2fr 1fr 1.1fr 1.2fr 0.9fr 0.9fr;
          gap: 12px;
          padding: 12px 18px;
          align-items: center;
        }
        .wf-table-head {
          font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-faint); font-weight: 600;
          border-bottom: 1px solid var(--border);
          background: rgba(124, 92, 255, 0.04);
        }
        .wf-row { border-top: 1px solid var(--border); width: 100%; text-align: left; font-size: 13.5px; }
        .wf-row:first-of-type { border-top: none; }
        .wf-row:hover { background: var(--bg-hover); }
        .wf-row.sel { background: rgba(124, 92, 255, 0.10); }
      `}</style>
    </div>
  );
}

function WorkflowDetail({ w }: { w: Workflow }) {
  const { dispatch } = useApp();
  return (
    <aside className="wf-detail">
      <div className="wf-detail-head">
        <button className="btn btn-icon" onClick={() => dispatch({ type: 'SELECT_WORKFLOW', id: null })}>×</button>
        <span style={{ fontSize: 11, color: 'var(--text-faint)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{w.area}</span>
      </div>
      <div style={{ padding: '0 20px' }}>
        <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 12 }}>{w.title}</h2>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 16 }}>
          <StatusTag status={w.status} />
          <PlatformBadges platforms={w.platforms} />
          <RoleBadges roles={w.roles} />
        </div>

        <div className="wf-meta">
          <div><span>Duration</span><strong>{(w.durationMs / 1000).toFixed(1)}s</strong></div>
          <div><span>Steps</span><strong>{w.steps.length}</strong></div>
          <div><span>Last run</span><strong>{w.lastRun}</strong></div>
        </div>

        <div className="label" style={{ marginTop: 18 }}>Steps</div>
        <ol className="wf-steps">
          {w.steps.map((s, i) => (
            <li key={s.id}>
              <span className="step-n">{String(i + 1).padStart(2, '0')}</span>
              <div>
                <div>{s.action}</div>
                {s.selector && <code className="step-sel">{s.selector}</code>}
                {s.expected && <div className="step-exp">↳ {s.expected}</div>}
              </div>
            </li>
          ))}
        </ol>

        <div style={{ display: 'flex', gap: 8, marginTop: 20 }}>
          <button className="btn btn-primary">Run now</button>
          <button className="btn btn-ghost">Export</button>
        </div>
      </div>

      <style>{`
        .wf-detail { background: var(--bg-elev); border-left: 1px solid var(--border); overflow-y: auto; }
        .wf-detail-head { display: flex; align-items: center; gap: 8px; padding: 14px 20px; border-bottom: 1px solid var(--border); }
        .wf-meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 12px; }
        .wf-meta > div { background: var(--bg-card); border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; }
        .wf-meta span { display: block; font-size: 10.5px; color: var(--text-faint); text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 4px; }
        .wf-meta strong { font-size: 14px; font-weight: 600; }
        .wf-steps { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 10px; }
        .wf-steps li { display: flex; gap: 12px; padding: 12px; background: var(--bg-card); border: 1px solid var(--border); border-radius: 8px; font-size: 13px; }
        .step-n { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 11px; color: var(--accent); font-weight: 700; padding-top: 1px; }
        .step-sel { display: inline-block; margin-top: 4px; font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 11px; color: var(--text-faint); background: var(--bg); padding: 2px 6px; border-radius: 4px; border: 1px solid var(--border); }
        .step-exp { font-size: 12px; color: var(--text-faint); margin-top: 4px; }
      `}</style>
    </aside>
  );
}
