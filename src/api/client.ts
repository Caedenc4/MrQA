// Lightweight typed REST + SSE client for the MrQA backend
const TOKEN_KEY = 'mrqa_token';
const USER_KEY = 'mrqa_user';

const BASE = (import.meta.env.VITE_API_URL as string | undefined) || 'http://localhost:4000';

export interface User {
  id: string;
  email: string;
  name: string;
}

export interface ApiProject {
  id: string;
  name: string;
  url: string;
  swatch: 'violet' | 'green' | 'cyan' | 'orange';
  mappingMode?: string;
  testingNotes?: string;
}

export type ApiTaskStatus =
  | 'inbox'
  | 'in_progress'
  | 'needs_help'
  | 'failed'
  | 'passed'
  | 'ready_for_developer';

export type ApiSeverity = 'critical' | 'high' | 'medium' | 'low';
export type ApiConfidence = 'high' | 'medium' | 'low';

export interface ApiCredentialSummary {
  id: string;
  label: string;
  username: string;
  accountType: string;
  configured: boolean;
  updatedAt: number;
}

export interface ApiProjectSettings {
  project: ApiProject;
  credential: ApiCredentialSummary | null;
}

export interface ApiQaTask {
  id: string;
  projectId: string;
  title: string;
  status: ApiTaskStatus;
  severity?: ApiSeverity;
  confidence?: ApiConfidence;
  pageUrl?: string;
  summary: string;
  expectedBehavior?: string;
  actualBehavior?: string;
  reproductionSteps: string[];
  developerHandoff?: string;
  createdBy: 'user' | 'agent';
  assignedAgentRunId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ApiTaskComment {
  id: string;
  taskId: string;
  authorType: 'user' | 'agent';
  body: string;
  createdAt: number;
}

export interface ApiEvidence {
  id: string;
  taskId: string;
  type: 'screenshot' | 'annotated_screenshot' | 'video' | 'console_log' | 'network_log' | 'dom_snapshot' | 'note';
  url?: string;
  text?: string;
  metadata?: Record<string, unknown>;
  createdAt: number;
}

export interface ApiSession {
  id: string;
  prompt: string;
  status: 'running' | 'paused' | 'completed' | 'queued' | 'failed' | 'stopped';
  parallel: number;
  workflowsFound: number;
  mode?: string;
  startedAt: number;
  completedAt: number | null;
  log?: { id: string; ts: number; kind: string; text: string }[];
  projectId?: string;
}

export interface ApiMappingMode {
  id: string;
  label: string;
  description: string;
  hint: string;
  family: 'playwright' | 'docs' | 'flow' | 'crawl';
  usesBrowser: boolean;
  usesLlm: boolean;
  tweaks?: Record<string, unknown>;
}

export interface ApiSnapshotSummary {
  id: string;
  sessionId: string;
  url: string;
  title: string;
  capturedAt: number;
  stats: { domNodes: number; interactiveCount: number; htmlBytes: number; visibleTextLength: number };
  linkCount: number;
  formCount: number;
  imageCount: number;
}

export interface ApiSnapshotDetail extends ApiSnapshotSummary {
  projectId: string;
  html: string;
  textPreview: string;
  links: Array<{ href: string; text: string; internal: boolean }>;
  forms: Array<{ action: string; method: string; fields: Array<{ name: string; type: string; required: boolean; placeholder?: string }> }>;
  buttons: Array<{ text: string; type: string; ariaLabel?: string }>;
  headings: Array<{ level: number; text: string }>;
  images: Array<{ src: string; alt: string; width?: number; height?: number }>;
  meta: Record<string, string>;
  scripts: string[];
  stylesheets: string[];
  inputs: Array<{ name: string; type: string; placeholder?: string }>;
  iframes: string[];
  extras: Record<string, unknown> | null;
}

export interface ApiMapSummary {
  id: string;
  sessionId: string;
  kind: string;
  title: string;
  description: string;
  generatedBy: 'deterministic' | 'llm';
  generatedAt: number;
}

export interface ApiMapDetail extends ApiMapSummary {
  projectId: string;
  data: unknown;
}

export interface ApiWorkflow {
  id: string;
  title: string;
  area: string;
  status: 'discovered' | 'exploring' | 'mapped' | 'verified' | 'broken';
  platforms: string[];
  roles: string[];
  steps: { id: string; action: string; selector?: string; expected?: string }[];
  durationMs: number;
  discoveredAt: number;
  lastRun: string;
}

export interface ApiDocument {
  id: string;
  name: string;
  kind: 'PRD' | 'Help docs' | 'Test plan' | 'Design' | 'API' | 'Other';
  size: string;
  uploadedAt: number;
}

export interface ApiChatMsg {
  id: string;
  role: 'user' | 'agent';
  text: string;
  ts: number;
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): User | null {
  const raw = localStorage.getItem(USER_KEY);
  return raw ? (JSON.parse(raw) as User) : null;
}

function setSession(token: string, user: User) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`${BASE}/api${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      message = body.error || message;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  // Auth
  async signup(email: string, password: string, name: string) {
    const out = await req<{ token: string; user: User }>('/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    });
    setSession(out.token, out.user);
    return out.user;
  },
  async login(email: string, password: string) {
    const out = await req<{ token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setSession(out.token, out.user);
    return out.user;
  },
  me: () => req<User>('/auth/me'),

  // Projects
  listProjects: () => req<ApiProject[]>('/projects'),
  createProject: (data: { name: string; url: string; swatch?: ApiProject['swatch']; mappingMode?: string }) =>
    req<ApiProject>('/projects', { method: 'POST', body: JSON.stringify(data) }),
  deleteProject: (id: string) => req<{ ok: true }>(`/projects/${id}`, { method: 'DELETE' }),
  getProjectSettings: (id: string) => req<ApiProjectSettings>(`/projects/${id}/settings`),
  updateProjectSettings: (
    id: string,
    data: {
      name: string;
      url: string;
      testingNotes?: string;
      credential?: { username?: string; password?: string; clear?: boolean };
    },
  ) => req<ApiProjectSettings>(`/projects/${id}/settings`, { method: 'PUT', body: JSON.stringify(data) }),

  // QA Tasks
  listTasks: (projectId: string) => req<ApiQaTask[]>(`/projects/${projectId}/tasks`),
  createTask: (
    projectId: string,
    data: {
      title: string;
      summary: string;
      status?: ApiTaskStatus;
      severity?: ApiSeverity;
      confidence?: ApiConfidence;
      pageUrl?: string;
      expectedBehavior?: string;
      actualBehavior?: string;
      reproductionSteps?: string[];
      developerHandoff?: string;
    },
  ) => req<ApiQaTask>(`/projects/${projectId}/tasks`, { method: 'POST', body: JSON.stringify(data) }),
  updateTask: (taskId: string, data: Partial<ApiQaTask>) =>
    req<ApiQaTask>(`/tasks/${taskId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  listTaskComments: (taskId: string) => req<ApiTaskComment[]>(`/tasks/${taskId}/comments`),
  addTaskComment: (taskId: string, body: string) =>
    req<ApiTaskComment>(`/tasks/${taskId}/comments`, { method: 'POST', body: JSON.stringify({ body }) }),
  listEvidence: (taskId: string) => req<ApiEvidence[]>(`/tasks/${taskId}/evidence`),

  // Mapping modes
  listMappingModes: () => req<ApiMappingMode[]>('/mapping-modes'),

  // Sessions
  listSessions: (projectId: string) => req<ApiSession[]>(`/projects/${projectId}/sessions`),
  getSession: (id: string) => req<ApiSession>(`/sessions/${id}`),
  startSession: (
    projectId: string,
    body: { prompt: string; url?: string; maxSteps?: number; mode?: string; headless?: boolean },
  ) =>
    req<{ id: string; status: string; mode: string }>(`/projects/${projectId}/sessions`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  pauseSession: (id: string) =>
    req<{ ok: true; status: string }>(`/sessions/${id}/pause`, { method: 'POST' }),
  resumeSession: (id: string) =>
    req<{ ok: true; status: string }>(`/sessions/${id}/resume`, { method: 'POST' }),
  stopSession: (id: string) =>
    req<{ ok: true; status: string }>(`/sessions/${id}/stop`, { method: 'POST' }),
  hintSession: (id: string, hint: string) =>
    req<{ ok: true }>(`/sessions/${id}/hint`, { method: 'POST', body: JSON.stringify({ hint }) }),

  // Snapshots
  listProjectSnapshots: (projectId: string) =>
    req<ApiSnapshotSummary[]>(`/projects/${projectId}/snapshots`),
  listSessionSnapshots: (sessionId: string) =>
    req<ApiSnapshotSummary[]>(`/sessions/${sessionId}/snapshots`),
  getSnapshot: (id: string) => req<ApiSnapshotDetail>(`/snapshots/${id}`),

  // Maps
  listProjectMaps: (projectId: string) => req<ApiMapSummary[]>(`/projects/${projectId}/maps`),
  listSessionMaps: (sessionId: string) => req<ApiMapSummary[]>(`/sessions/${sessionId}/maps`),
  getMap: (id: string) => req<ApiMapDetail>(`/maps/${id}`),

  // Workflows
  listWorkflows: (projectId: string) => req<ApiWorkflow[]>(`/projects/${projectId}/workflows`),

  // Documents
  listDocuments: (projectId: string) => req<ApiDocument[]>(`/projects/${projectId}/documents`),
  addDocument: (projectId: string, data: { name: string; kind: ApiDocument['kind']; content?: string }) =>
    req<ApiDocument>(`/projects/${projectId}/documents`, { method: 'POST', body: JSON.stringify(data) }),
  deleteDocument: (id: string) => req<{ ok: true }>(`/documents/${id}`, { method: 'DELETE' }),

  // Chat
  listChat: (projectId: string) => req<ApiChatMsg[]>(`/projects/${projectId}/chat`),
  sendChat: (projectId: string, text: string) =>
    req<{ user: ApiChatMsg; agent: ApiChatMsg; sessionId: string | null; task?: ApiQaTask }>(
      `/projects/${projectId}/chat`,
      { method: 'POST', body: JSON.stringify({ text }) },
    ),
};

// SSE — token via query so EventSource works
export function streamSession(
  sessionId: string,
  handlers: {
    log?: (e: { id: string; ts: number; kind: string; text: string }) => void;
    status?: (s: { status: string; workflowsFound?: number }) => void;
    workflow?: (w: { id: string; title: string }) => void;
    snapshot?: (s: { id: string; url: string; title: string; htmlBytes: number; extraKinds?: string[] }) => void;
    map?: (m: { id: string; kind: string; title: string }) => void;
    frame?: (f: { step: number; url: string; title: string; jpeg: string }) => void;
  },
) {
  const token = getToken();
  const es = new EventSource(`${BASE}/api/stream/session/${sessionId}?token=${encodeURIComponent(token || '')}`);
  if (handlers.log) es.addEventListener('log', (e) => handlers.log!(JSON.parse((e as MessageEvent).data)));
  if (handlers.status) es.addEventListener('status', (e) => handlers.status!(JSON.parse((e as MessageEvent).data)));
  if (handlers.workflow) es.addEventListener('workflow', (e) => handlers.workflow!(JSON.parse((e as MessageEvent).data)));
  if (handlers.snapshot) es.addEventListener('snapshot', (e) => handlers.snapshot!(JSON.parse((e as MessageEvent).data)));
  if (handlers.map) es.addEventListener('map', (e) => handlers.map!(JSON.parse((e as MessageEvent).data)));
  if (handlers.frame) es.addEventListener('frame', (e) => handlers.frame!(JSON.parse((e as MessageEvent).data)));
  return () => es.close();
}

export function streamProject(
  projectId: string,
  handlers: {
    workflow?: (w: { id: string; title: string }) => void;
    map?: (m: { id: string; kind: string; title: string }) => void;
  },
) {
  const token = getToken();
  const es = new EventSource(`${BASE}/api/stream/project/${projectId}?token=${encodeURIComponent(token || '')}`);
  if (handlers.workflow) es.addEventListener('workflow', (e) => handlers.workflow!(JSON.parse((e as MessageEvent).data)));
  if (handlers.map) es.addEventListener('map', (e) => handlers.map!(JSON.parse((e as MessageEvent).data)));
  return () => es.close();
}
