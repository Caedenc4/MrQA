import { useRef } from 'react';
import { useApp } from '../state/store';
import type { DocItem } from '../state/types';

const KIND_COLOR: Record<DocItem['kind'], string> = {
  PRD: 'violet', 'Help docs': 'info', 'Test plan': 'warn', Design: 'success', API: 'danger', Other: '',
};

export function Documents() {
  const { activeProject, uploadDoc, removeDoc } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);

  function inferKind(name: string): DocItem['kind'] {
    const n = name.toLowerCase();
    if (n.includes('prd') || n.includes('requirement')) return 'PRD';
    if (n.includes('help') || n.includes('docs')) return 'Help docs';
    if (n.includes('test') || n.includes('plan')) return 'Test plan';
    if (n.includes('design') || n.endsWith('.fig') || n.includes('figma')) return 'Design';
    if (n.endsWith('.yaml') || n.endsWith('.yml') || n.endsWith('.json') || n.includes('openapi') || n.includes('api')) return 'API';
    return 'Other';
  }

  async function onFiles(files: FileList | null) {
    if (!files) return;
    for (const f of Array.from(files)) {
      const text = await readAsText(f);
      try {
        await uploadDoc({ name: f.name, kind: inferKind(f.name), content: text });
      } catch (e) {
        console.error('upload failed', e);
      }
    }
  }

  async function readAsText(file: File): Promise<string | undefined> {
    if (file.size > 200_000) return undefined;
    try {
      return await file.text();
    } catch {
      return undefined;
    }
  }

  return (
    <div className="content">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 16 }}>
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 700 }}>Documents</h1>
          <p style={{ color: 'var(--text-faint)', fontSize: 13, marginTop: 4 }}>
            The agent uses these to understand business logic, dynamic behaviors, feature flags, and integrations.
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => fileRef.current?.click()}>+ Add document</button>
        <input
          ref={fileRef}
          type="file"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }}
        />
      </div>

      <div
        className="dropzone"
        onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('over'); }}
        onDragLeave={(e) => e.currentTarget.classList.remove('over')}
        onDrop={(e) => { e.preventDefault(); e.currentTarget.classList.remove('over'); onFiles(e.dataTransfer.files); }}
        onClick={() => fileRef.current?.click()}
      >
        <div style={{ fontSize: 24, marginBottom: 8 }}>↑</div>
        <strong>Drop files here</strong>
        <span style={{ display: 'block', color: 'var(--text-faint)', fontSize: 12.5, marginTop: 4 }}>
          PDFs, markdown, OpenAPI, design exports, test plans
        </span>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-head"><h3>Indexed context · {activeProject.documents.length}</h3></div>
        {activeProject.documents.length === 0 && (
          <div style={{ padding: 30, textAlign: 'center', color: 'var(--text-faint)' }}>No documents yet.</div>
        )}
        {activeProject.documents.map((d) => (
          <div key={d.id} className="doc-row">
            <span className="doc-icon" aria-hidden>📄</span>
            <span className="doc-name">{d.name}</span>
            <span className={`tag ${KIND_COLOR[d.kind]}`}>{d.kind}</span>
            <span style={{ color: 'var(--text-faint)', fontSize: 12 }}>{d.size}</span>
            <span style={{ color: 'var(--text-faint)', fontSize: 12 }}>{relTime(d.uploadedAt)}</span>
            <button
              className="btn btn-icon"
              onClick={() => removeDoc(d.id)}
              aria-label="Remove"
            >×</button>
          </div>
        ))}
      </div>

      <style>{`
        .dropzone {
          border: 1.5px dashed var(--border-strong);
          border-radius: var(--radius);
          padding: 36px;
          text-align: center;
          background: var(--bg-card);
          color: var(--text-dim);
          cursor: pointer;
          transition: border-color 200ms ease, background 200ms ease;
        }
        .dropzone.over, .dropzone:hover { border-color: var(--accent); background: var(--bg-hover); color: var(--text); }
        .doc-row {
          display: grid;
          grid-template-columns: auto 1fr auto auto auto auto;
          gap: 14px;
          align-items: center;
          padding: 12px 18px;
          border-top: 1px solid var(--border);
          font-size: 13.5px;
        }
        .doc-row:first-of-type { border-top: none; }
        .doc-row:hover { background: var(--bg-hover); }
        .doc-name { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 12.5px; }
      `}</style>
    </div>
  );
}

function relTime(ts: number) {
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'just now';
  if (diff < 3600_000) return `${Math.round(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`;
  return `${Math.round(diff / 86_400_000)}d ago`;
}
