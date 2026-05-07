// Domain types for the MrQA application

export type Platform = 'web' | 'ios' | 'android';
export type Role = 'admin' | 'member' | 'guest' | 'owner';
export type WorkflowStatus = 'discovered' | 'exploring' | 'mapped' | 'verified' | 'broken';

export interface WorkflowStep {
  id: string;
  action: string;
  selector?: string;
  expected?: string;
}

export interface Workflow {
  id: string;
  title: string;
  area: string;
  status: WorkflowStatus;
  platforms: Platform[];
  roles: Role[];
  steps: WorkflowStep[];
  lastRun: string;
  durationMs: number;
  discoveredAt: number;
}

export interface Project {
  id: string;
  name: string;
  url: string;
  swatch: 'violet' | 'green' | 'cyan' | 'orange';
  mappingMode?: string;
  workflows: Workflow[];
  documents: DocItem[];
  sessions: Session[];
  chat: ChatMessage[];
}

export interface DocItem {
  id: string;
  name: string;
  kind: 'PRD' | 'Help docs' | 'Test plan' | 'Design' | 'API' | 'Other';
  size: string;
  uploadedAt: number;
}

export interface Session {
  id: string;
  prompt: string;
  status: 'running' | 'completed' | 'queued' | 'failed';
  startedAt: number;
  completedAt?: number;
  workflowsFound: number;
  parallel: number;
  mode?: string;
  log: SessionLogEntry[];
}

export interface SessionLogEntry {
  id: string;
  ts: number;
  kind: 'discovered' | 'exploring' | 'mapped' | 'switching' | 'info' | 'error';
  text: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'agent';
  text: string;
  ts: number;
  attachments?: { kind: 'workflow' | 'log'; refId: string; label: string }[];
}

export type View = 'overview' | 'workflows' | 'sessions' | 'maps' | 'snapshots' | 'chat' | 'docs' | 'settings';
