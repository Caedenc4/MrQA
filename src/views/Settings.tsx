import { useApp } from '../state/store';

export function Settings() {
  const { activeProject } = useApp();
  return (
    <div className="content" style={{ maxWidth: 760 }}>
      <h1 style={{ fontSize: 20, fontWeight: 700, marginBottom: 16 }}>Project settings</h1>

      <div className="card">
        <div className="card-head"><h3>Application</h3></div>
        <div className="card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Field label="Project name" defaultValue={activeProject.name} />
          <Field label="Application URL" defaultValue={activeProject.url} />
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-head"><h3>Platforms</h3></div>
        <div className="card-pad" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {(['Web', 'iOS', 'Android'] as const).map((p) => (
            <label key={p} className="toggle">
              <input type="checkbox" defaultChecked />
              <span>{p}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-head"><h3>User roles</h3></div>
        <div className="card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {[
            { role: 'Owner', email: 'owner@acme.test' },
            { role: 'Admin', email: 'admin@acme.test' },
            { role: 'Member', email: 'member@acme.test' },
            { role: 'Guest', email: 'guest@acme.test' },
          ].map((r) => (
            <div key={r.role} className="role-row">
              <span className="tag violet">{r.role}</span>
              <code style={{ fontFamily: 'JetBrains Mono, ui-monospace, monospace', fontSize: 12.5 }}>{r.email}</code>
              <span style={{ flex: 1 }} />
              <button className="btn btn-ghost">Edit credentials</button>
            </div>
          ))}
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-head"><h3>Agent behavior</h3></div>
        <div className="card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Field label="Max parallel sessions" defaultValue="12" />
          <Field label="Per-session timeout (seconds)" defaultValue="180" />
          <label className="toggle">
            <input type="checkbox" defaultChecked />
            <span>Self-heal flows when the UI changes</span>
          </label>
          <label className="toggle">
            <input type="checkbox" defaultChecked />
            <span>Notify in chat when new flows are mapped</span>
          </label>
          <label className="toggle">
            <input type="checkbox" />
            <span>Auto-run map after each deploy</span>
          </label>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16, borderColor: 'rgba(255, 85, 119, 0.3)' }}>
        <div className="card-head"><h3 style={{ color: 'var(--danger)' }}>Danger zone</h3></div>
        <div className="card-pad" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontWeight: 500 }}>Delete this project</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-faint)' }}>All workflows, sessions, and chat history will be permanently removed.</div>
          </div>
          <button className="btn btn-ghost" style={{ borderColor: 'rgba(255, 85, 119, 0.4)', color: 'var(--danger)' }}>Delete project</button>
        </div>
      </div>

      <style>{`
        .toggle { display: inline-flex; align-items: center; gap: 8px; font-size: 13.5px; cursor: pointer; padding: 6px 0; }
        .toggle input { accent-color: var(--accent); width: 16px; height: 16px; }
        .role-row { display: flex; align-items: center; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--border); }
        .role-row:last-child { border-bottom: none; }
      `}</style>
    </div>
  );
}

function Field({ label, defaultValue }: { label: string; defaultValue: string }) {
  return (
    <div>
      <label className="label">{label}</label>
      <input className="input" defaultValue={defaultValue} />
    </div>
  );
}
