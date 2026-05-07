import { useApp } from '../state/store';
import { StatusTag, PlatformBadges } from '../components/Badges';

export function Overview() {
  const { activeProject, dispatch } = useApp();
  const total = activeProject.workflows.length;
  const verified = activeProject.workflows.filter((w) => w.status === 'verified').length;
  const broken = activeProject.workflows.filter((w) => w.status === 'broken').length;
  const mapped = activeProject.workflows.filter((w) => w.status === 'mapped').length;

  const areas = Array.from(new Set(activeProject.workflows.map((w) => w.area)));
  const lastSession = activeProject.sessions[0];
  const recent = [...activeProject.workflows]
    .sort((a, b) => b.discoveredAt - a.discoveredAt)
    .slice(0, 6);

  return (
    <div className="content">
      <div className="overview-head">
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700 }}>{activeProject.name}</h1>
          <p style={{ color: 'var(--text-faint)', fontSize: 13, marginTop: 4 }}>{activeProject.url}</p>
        </div>
        <button className="btn btn-primary" onClick={() => dispatch({ type: 'SET_VIEW', view: 'chat' })}>
          + New mapping run
        </button>
      </div>

      <div className="kpi-grid">
        <Kpi label="Total workflows" value={total} sub={`${areas.length} areas`} />
        <Kpi label="Verified" value={verified} sub={`${Math.round((verified / total) * 100)}% of total`} accent="success" />
        <Kpi label="Mapped (pending)" value={mapped} sub="awaiting verification" accent="violet" />
        <Kpi label="Broken" value={broken} sub={broken ? 'needs attention' : 'all good'} accent={broken ? 'danger' : undefined} />
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-head">
            <h3>Recently discovered</h3>
            <span className="spacer" />
            <button className="btn btn-ghost" onClick={() => dispatch({ type: 'SET_VIEW', view: 'workflows' })}>
              View all →
            </button>
          </div>
          <div className="recent-list">
            {recent.map((w) => (
              <button
                key={w.id}
                className="recent-row"
                onClick={() => {
                  dispatch({ type: 'SELECT_WORKFLOW', id: w.id });
                  dispatch({ type: 'SET_VIEW', view: 'workflows' });
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                  <span style={{ fontWeight: 500 }}>{w.title}</span>
                  <span style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>{w.area}</span>
                </div>
                <span className="recent-meta">
                  <PlatformBadges platforms={w.platforms} />
                  <StatusTag status={w.status} />
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <h3>Coverage by area</h3>
          </div>
          <div className="card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {areas.map((area) => {
              const inArea = activeProject.workflows.filter((w) => w.area === area);
              const v = inArea.filter((w) => w.status === 'verified').length;
              const pct = (v / inArea.length) * 100;
              return (
                <div key={area}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
                    <span>{area}</span>
                    <span style={{ color: 'var(--text-faint)' }}>{v} / {inArea.length} verified</span>
                  </div>
                  <div className="coverage-bar"><div className="coverage-fill" style={{ width: `${pct}%` }} /></div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {lastSession && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card-head">
            <h3>Last session</h3>
            <span className="spacer" />
            <button className="btn btn-ghost" onClick={() => dispatch({ type: 'SET_VIEW', view: 'sessions' })}>
              View all sessions →
            </button>
          </div>
          <div className="card-pad" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16 }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 500 }}>{lastSession.prompt}</div>
              <div style={{ fontSize: 12, color: 'var(--text-faint)', marginTop: 4 }}>
                {lastSession.workflowsFound} workflows · {lastSession.parallel} parallel sessions ·{' '}
                {lastSession.completedAt && lastSession.startedAt
                  ? `${Math.round((lastSession.completedAt - lastSession.startedAt) / 60000)}m`
                  : 'in progress'}
              </div>
            </div>
            <span className={`tag ${lastSession.status === 'completed' ? 'success' : 'info'}`}>{lastSession.status}</span>
          </div>
        </div>
      )}

      <style>{`
        .overview-head { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 20px; }
        .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 16px; }
        .kpi { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); padding: 16px; }
        .kpi .kpi-label { font-size: 11.5px; color: var(--text-faint); text-transform: uppercase; letter-spacing: 0.04em; font-weight: 600; }
        .kpi .kpi-value { font-size: 28px; font-weight: 700; margin-top: 6px; }
        .kpi .kpi-sub { font-size: 11.5px; color: var(--text-faint); margin-top: 4px; }
        .kpi.success .kpi-value { color: var(--success); }
        .kpi.violet .kpi-value { color: var(--accent); }
        .kpi.danger .kpi-value { color: var(--danger); }
        .grid-2 { display: grid; grid-template-columns: 1.4fr 1fr; gap: 16px; }
        .recent-list { display: flex; flex-direction: column; }
        .recent-row { display: flex; justify-content: space-between; align-items: center; padding: 12px 18px; border-top: 1px solid var(--border); width: 100%; text-align: left; }
        .recent-row:first-child { border-top: none; }
        .recent-row:hover { background: var(--bg-hover); }
        .recent-meta { display: flex; align-items: center; gap: 8px; }
        .coverage-bar { height: 6px; background: var(--bg-elev); border-radius: 999px; overflow: hidden; border: 1px solid var(--border); }
        .coverage-fill { height: 100%; background: linear-gradient(90deg, var(--accent), var(--accent-2)); border-radius: 999px; transition: width 400ms ease; }
        @media (max-width: 1100px) { .kpi-grid { grid-template-columns: repeat(2, 1fr); } .grid-2 { grid-template-columns: 1fr; } }
      `}</style>
    </div>
  );
}

function Kpi({ label, value, sub, accent }: { label: string; value: number | string; sub?: string; accent?: string }) {
  return (
    <div className={`kpi ${accent ?? ''}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}
