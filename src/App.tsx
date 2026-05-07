import { AppProvider, useApp } from './state/store';
import { AuthProvider, useAuth } from './state/auth';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { Overview } from './views/Overview';
import { Workflows } from './views/Workflows';
import { Sessions } from './views/Sessions';
import { Maps } from './views/Maps';
import { Snapshots } from './views/Snapshots';
import { Chat } from './views/Chat';
import { Documents } from './views/Documents';
import { Settings } from './views/Settings';
import { AuthGate } from './views/AuthGate';

function Shell() {
  const { state, loading } = useApp();
  if (loading) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', minHeight: '100vh', color: 'var(--text-dim)', fontSize: 13 }}>
        Loading…
      </div>
    );
  }
  return (
    <div className="app">
      <Sidebar />
      <div className="main">
        <Topbar />
        {state.view === 'overview' && <Overview />}
        {state.view === 'workflows' && <Workflows />}
        {state.view === 'sessions' && <Sessions />}
        {state.view === 'maps' && <Maps />}
        {state.view === 'snapshots' && <Snapshots />}
        {state.view === 'chat' && <Chat />}
        {state.view === 'docs' && <Documents />}
        {state.view === 'settings' && <Settings />}
      </div>
    </div>
  );
}

function Authed() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', minHeight: '100vh', color: 'var(--text-dim)', fontSize: 13 }}>
        …
      </div>
    );
  }
  if (!user) return <AuthGate />;
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Authed />
    </AuthProvider>
  );
}
