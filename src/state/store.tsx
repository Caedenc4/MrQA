import { createContext, useCallback, useContext, useEffect, useReducer, useRef, type ReactNode } from 'react';
import type { Project, Workflow, ChatMessage, Session, SessionLogEntry, View, DocItem } from './types';
import {
  api,
  streamProject,
  streamSession,
  type ApiChatMsg,
  type ApiDocument,
  type ApiProject,
  type ApiSession,
  type ApiWorkflow,
} from '../api/client';

interface AppState {
  projects: Project[];
  activeProjectId: string;
  view: View;
  selectedWorkflowId: string | null;
  selectedSessionId: string | null;
}

type Action =
  | { type: 'SET_VIEW'; view: View }
  | { type: 'SET_PROJECT'; id: string }
  | { type: 'SELECT_WORKFLOW'; id: string | null }
  | { type: 'SELECT_SESSION'; id: string | null }
  | { type: 'ADD_CHAT'; projectId: string; msg: ChatMessage }
  | { type: 'UPDATE_CHAT'; projectId: string; msgId: string; text: string }
  | { type: 'ADD_SESSION'; projectId: string; session: Session }
  | { type: 'APPEND_SESSION_LOG'; projectId: string; sessionId: string; entry: SessionLogEntry }
  | { type: 'COMPLETE_SESSION'; projectId: string; sessionId: string; workflowsFound: number }
  | { type: 'ADD_WORKFLOW'; projectId: string; workflow: Workflow }
  | { type: 'UPDATE_WORKFLOW_STATUS'; projectId: string; workflowId: string; status: Workflow['status'] }
  | { type: 'ADD_DOC'; projectId: string; doc: Project['documents'][number] }
  | { type: 'REMOVE_DOC'; projectId: string; docId: string }
  | { type: 'SET_PROJECTS'; projects: Project[]; activeProjectId?: string }
  | { type: 'HYDRATE_PROJECT'; projectId: string; data: Partial<Project> };

const initial: AppState = {
  projects: [],
  activeProjectId: '',
  view: 'overview',
  selectedWorkflowId: null,
  selectedSessionId: null,
};

function patchProject(state: AppState, projectId: string, fn: (p: Project) => Project): AppState {
  return {
    ...state,
    projects: state.projects.map((p) => (p.id === projectId ? fn(p) : p)),
  };
}

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'SET_VIEW':
      return { ...state, view: action.view };
    case 'SET_PROJECT':
      return { ...state, activeProjectId: action.id, selectedWorkflowId: null, selectedSessionId: null };
    case 'SELECT_WORKFLOW':
      return { ...state, selectedWorkflowId: action.id };
    case 'SELECT_SESSION':
      return { ...state, selectedSessionId: action.id };
    case 'ADD_CHAT':
      return patchProject(state, action.projectId, (p) => ({ ...p, chat: [...p.chat, action.msg] }));
    case 'UPDATE_CHAT':
      return patchProject(state, action.projectId, (p) => ({
        ...p,
        chat: p.chat.map((m) => (m.id === action.msgId ? { ...m, text: action.text } : m)),
      }));
    case 'ADD_SESSION':
      return patchProject(state, action.projectId, (p) => ({ ...p, sessions: [action.session, ...p.sessions] }));
    case 'APPEND_SESSION_LOG':
      return patchProject(state, action.projectId, (p) => ({
        ...p,
        sessions: p.sessions.map((s) =>
          s.id === action.sessionId ? { ...s, log: [...s.log, action.entry] } : s,
        ),
      }));
    case 'COMPLETE_SESSION':
      return patchProject(state, action.projectId, (p) => ({
        ...p,
        sessions: p.sessions.map((s) =>
          s.id === action.sessionId
            ? { ...s, status: 'completed', completedAt: Date.now(), workflowsFound: action.workflowsFound }
            : s,
        ),
      }));
    case 'ADD_WORKFLOW':
      return patchProject(state, action.projectId, (p) => ({ ...p, workflows: [action.workflow, ...p.workflows] }));
    case 'UPDATE_WORKFLOW_STATUS':
      return patchProject(state, action.projectId, (p) => ({
        ...p,
        workflows: p.workflows.map((w) =>
          w.id === action.workflowId ? { ...w, status: action.status } : w,
        ),
      }));
    case 'ADD_DOC':
      return patchProject(state, action.projectId, (p) => ({ ...p, documents: [action.doc, ...p.documents] }));
    case 'REMOVE_DOC':
      return patchProject(state, action.projectId, (p) => ({
        ...p,
        documents: p.documents.filter((d) => d.id !== action.docId),
      }));
    case 'SET_PROJECTS':
      return {
        ...state,
        projects: action.projects,
        activeProjectId: action.activeProjectId || state.activeProjectId || action.projects[0]?.id || '',
      };
    case 'HYDRATE_PROJECT':
      return patchProject(state, action.projectId, (p) => ({ ...p, ...action.data }));
    default:
      return state;
  }
}

interface AppContextValue {
  state: AppState;
  dispatch: React.Dispatch<Action>;
  activeProject: Project;
  loading: boolean;
  startSession: (prompt: string, opts?: { url?: string; maxSteps?: number; mode?: string }) => Promise<string | null>;
  sendChat: (text: string) => Promise<void>;
  uploadDoc: (data: { name: string; kind: DocItem['kind']; content?: string }) => Promise<void>;
  removeDoc: (id: string) => Promise<void>;
  createProject: (data: { name: string; url: string; swatch?: ApiProject['swatch']; mappingMode?: string }) => Promise<void>;
}

const AppCtx = createContext<AppContextValue | null>(null);

function emptyProject(p: ApiProject): Project {
  return {
    id: p.id,
    name: p.name,
    url: p.url,
    swatch: p.swatch,
    mappingMode: p.mappingMode,
    workflows: [],
    documents: [],
    sessions: [],
    chat: [],
  };
}

function toWorkflow(w: ApiWorkflow): Workflow {
  return {
    id: w.id,
    title: w.title,
    area: w.area,
    status: w.status,
    platforms: w.platforms as Workflow['platforms'],
    roles: w.roles as Workflow['roles'],
    steps: w.steps,
    durationMs: w.durationMs,
    discoveredAt: w.discoveredAt,
    lastRun: w.lastRun,
  };
}

function toSession(s: ApiSession): Session {
  return {
    id: s.id,
    prompt: s.prompt,
    status: s.status,
    parallel: s.parallel,
    workflowsFound: s.workflowsFound,
    startedAt: s.startedAt,
    completedAt: s.completedAt ?? undefined,
    log: (s.log || []).map<SessionLogEntry>((l) => ({
      id: l.id,
      ts: l.ts,
      kind: l.kind as SessionLogEntry['kind'],
      text: l.text,
    })),
  };
}

function toDoc(d: ApiDocument): DocItem {
  return { id: d.id, name: d.name, kind: d.kind, size: d.size, uploadedAt: d.uploadedAt };
}

function toChat(m: ApiChatMsg): ChatMessage {
  return { id: m.id, role: m.role, text: m.text, ts: m.ts };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initial);
  const [loading, setLoading] = useReducer((_: boolean, v: boolean) => v, true);
  const sessionStreams = useRef(new Map<string, () => void>());
  const projectStreamRef = useRef<(() => void) | null>(null);
  const activeIdRef = useRef('');
  activeIdRef.current = state.activeProjectId;

  const refreshActiveData = useCallback(async (projectId: string) => {
    const [workflows, sessions, docs, chat] = await Promise.all([
      api.listWorkflows(projectId),
      api.listSessions(projectId),
      api.listDocuments(projectId),
      api.listChat(projectId),
    ]);
    dispatch({
      type: 'HYDRATE_PROJECT',
      projectId,
      data: {
        workflows: workflows.map(toWorkflow),
        sessions: sessions.map(toSession),
        documents: docs.map(toDoc),
        chat: chat.map(toChat),
      },
    });
  }, []);

  const subscribeToSession = useCallback((projectId: string, sessionId: string) => {
    if (sessionStreams.current.has(sessionId)) return;
    const close = streamSession(sessionId, {
      log: (entry) => {
        dispatch({
          type: 'APPEND_SESSION_LOG',
          projectId,
          sessionId,
          entry: {
            id: entry.id,
            ts: entry.ts,
            kind: entry.kind as SessionLogEntry['kind'],
            text: entry.text,
          },
        });
      },
      status: (s) => {
        dispatch({
          type: 'COMPLETE_SESSION',
          projectId,
          sessionId,
          workflowsFound: s.workflowsFound ?? 0,
        });
        if (s.status !== 'running') {
          sessionStreams.current.get(sessionId)?.();
          sessionStreams.current.delete(sessionId);
        }
      },
    });
    sessionStreams.current.set(sessionId, close);
  }, []);

  // Initial load
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await api.listProjects();
        if (list.length === 0) {
          const created = await api.createProject({
            name: 'Default Project',
            url: 'https://example.com',
            swatch: 'violet',
          });
          list.push(created);
        }
        if (cancelled) return;
        const projects = list.map(emptyProject);
        dispatch({ type: 'SET_PROJECTS', projects, activeProjectId: list[0].id });
      } catch (err) {
        console.error('initial load failed', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // When active project changes, refresh its data and re-attach streams
  useEffect(() => {
    if (!state.activeProjectId) return;
    refreshActiveData(state.activeProjectId).catch((err) => console.error(err));

    projectStreamRef.current?.();
    projectStreamRef.current = streamProject(state.activeProjectId, {
      workflow: () => {
        api.listWorkflows(state.activeProjectId).then((rows) => {
          dispatch({
            type: 'HYDRATE_PROJECT',
            projectId: state.activeProjectId,
            data: { workflows: rows.map(toWorkflow) },
          });
        });
      },
    });
    return () => {
      projectStreamRef.current?.();
      projectStreamRef.current = null;
    };
  }, [state.activeProjectId, refreshActiveData]);

  // Auto-subscribe to any running sessions for the active project
  useEffect(() => {
    const proj = state.projects.find((p) => p.id === state.activeProjectId);
    proj?.sessions.forEach((s) => {
      if (s.status === 'running') subscribeToSession(proj.id, s.id);
    });
  }, [state.projects, state.activeProjectId, subscribeToSession]);

  // Cleanup
  useEffect(() => {
    return () => {
      sessionStreams.current.forEach((fn) => fn());
      sessionStreams.current.clear();
      projectStreamRef.current?.();
    };
  }, []);

  const activeProject =
    state.projects.find((p) => p.id === state.activeProjectId) ||
    ({
      id: '',
      name: '—',
      url: '',
      swatch: 'violet',
      workflows: [],
      documents: [],
      sessions: [],
      chat: [],
    } as Project);

  const value: AppContextValue = {
    state,
    dispatch,
    activeProject,
    loading,
    startSession: async (prompt, opts) => {
      const projectId = activeIdRef.current;
      if (!projectId) return null;
      const r = await api.startSession(projectId, { prompt, ...opts });
      const session: Session = {
        id: r.id,
        prompt,
        status: 'running',
        parallel: 1,
        workflowsFound: 0,
        startedAt: Date.now(),
        log: [],
      };
      dispatch({ type: 'ADD_SESSION', projectId, session });
      dispatch({ type: 'SELECT_SESSION', id: r.id });
      subscribeToSession(projectId, r.id);
      return r.id;
    },
    sendChat: async (text) => {
      const projectId = activeIdRef.current;
      if (!projectId) return;
      const r = await api.sendChat(projectId, text);
      dispatch({ type: 'ADD_CHAT', projectId, msg: toChat(r.user) });
      dispatch({ type: 'ADD_CHAT', projectId, msg: toChat(r.agent) });
      if (r.sessionId) {
        await refreshActiveData(projectId);
        subscribeToSession(projectId, r.sessionId);
      }
    },
    uploadDoc: async (data) => {
      const projectId = activeIdRef.current;
      if (!projectId) return;
      const created = await api.addDocument(projectId, data);
      dispatch({ type: 'ADD_DOC', projectId, doc: toDoc(created) });
    },
    removeDoc: async (id) => {
      const projectId = activeIdRef.current;
      await api.deleteDocument(id);
      dispatch({ type: 'REMOVE_DOC', projectId, docId: id });
    },
    createProject: async (data) => {
      const created = await api.createProject(data);
      dispatch({
        type: 'SET_PROJECTS',
        projects: [...state.projects, emptyProject(created)],
        activeProjectId: created.id,
      });
    },
  };

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp() {
  const ctx = useContext(AppCtx);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
