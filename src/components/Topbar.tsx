import { useApp } from '../state/store';

const VIEW_LABELS: Record<string, string> = {
  overview: 'Overview',
  workflows: 'Workflows',
  sessions: 'Sessions',
  chat: 'Chat',
  docs: 'Documents',
  settings: 'Settings',
};

export function Topbar({ children }: { children?: React.ReactNode }) {
  const { state, activeProject } = useApp();
  const running = activeProject.sessions.some((s) => s.status === 'running');
  return (
    <div className="topbar">
      <div className="crumbs">
        <span>{activeProject.name}</span>
        <span className="sep">/</span>
        <span className="here">{VIEW_LABELS[state.view] ?? state.view}</span>
      </div>
      <div className="topbar-spacer" />
      <span className="status-pill">
        <span className="pulse" />
        {running ? 'Agent running' : 'Agent idle'}
      </span>
      {children}
    </div>
  );
}
