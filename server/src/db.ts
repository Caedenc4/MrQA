import { MongoClient, type Db, type Collection } from 'mongodb';
import { ENV } from './env.js';
import type { MappingModeId } from './mappingModes.js';

export interface UserDoc {
  _id: string;
  email: string;
  password_hash: string;
  name: string;
  created_at: number;
}

export interface ProjectDoc {
  _id: string;
  user_id: string;
  name: string;
  url: string;
  swatch: 'violet' | 'green' | 'cyan' | 'orange';
  mapping_mode: MappingModeId;
  created_at: number;
}

export interface SessionDoc {
  _id: string;
  project_id: string;
  prompt: string;
  status: 'running' | 'completed' | 'failed';
  parallel: number;
  workflows_found: number;
  mode: MappingModeId;
  started_at: number;
  completed_at: number | null;
}

export interface SessionLogDoc {
  _id: string;
  session_id: string;
  ts: number;
  kind: string;
  text: string;
}

export interface WorkflowDoc {
  _id: string;
  project_id: string;
  session_id: string | null;
  title: string;
  area: string;
  status: string;
  platforms: string[];
  roles: string[];
  steps: Array<{ id: string; action: string; selector?: string; expected?: string }>;
  duration_ms: number;
  discovered_at: number;
  last_run: string;
}

export interface DocumentDoc {
  _id: string;
  project_id: string;
  name: string;
  kind: 'PRD' | 'Help docs' | 'Test plan' | 'Design' | 'API' | 'Other';
  size: string;
  content: string | null;
  uploaded_at: number;
}

export interface ChatMessageDoc {
  _id: string;
  project_id: string;
  role: 'user' | 'agent';
  text: string;
  ts: number;
}

export interface PageSnapshotDoc {
  _id: string;
  project_id: string;
  session_id: string;
  url: string;
  title: string;
  capturedAt: number;
  html: string;
  textPreview: string;
  links: Array<{ href: string; text: string; internal: boolean }>;
  forms: Array<{
    action: string;
    method: string;
    fields: Array<{ name: string; type: string; required: boolean; placeholder?: string }>;
  }>;
  buttons: Array<{ text: string; type: string; ariaLabel?: string }>;
  headings: Array<{ level: number; text: string }>;
  images: Array<{ src: string; alt: string; width?: number; height?: number }>;
  meta: Record<string, string>;
  scripts: string[];
  stylesheets: string[];
  inputs: Array<{ name: string; type: string; placeholder?: string }>;
  iframes: string[];
  stats: {
    domNodes: number;
    interactiveCount: number;
    htmlBytes: number;
    visibleTextLength: number;
  };
  extras?: Record<string, unknown>;
}

export interface MapDoc {
  _id: string;
  project_id: string;
  session_id: string;
  kind: string;
  title: string;
  description: string;
  generated_by: 'deterministic' | 'llm';
  data: unknown;
  generated_at: number;
}

export const client = new MongoClient(ENV.MONGODB_URI, {
  serverSelectionTimeoutMS: 10_000,
});

let database: Db | null = null;

export async function connectDb(): Promise<Db> {
  if (database) return database;
  await client.connect();
  database = client.db(ENV.MONGODB_DB);
  await ensureIndexes(database);
  return database;
}

export function db(): Db {
  if (!database) throw new Error('Mongo not connected. Call connectDb() first.');
  return database;
}

export const col = {
  users: () => db().collection<UserDoc>('users'),
  projects: () => db().collection<ProjectDoc>('projects'),
  sessions: () => db().collection<SessionDoc>('sessions'),
  sessionLog: () => db().collection<SessionLogDoc>('session_log'),
  workflows: () => db().collection<WorkflowDoc>('workflows'),
  documents: () => db().collection<DocumentDoc>('documents'),
  chat: () => db().collection<ChatMessageDoc>('chat_messages'),
  snapshots: () => db().collection<PageSnapshotDoc>('page_snapshots'),
  maps: () => db().collection<MapDoc>('maps'),
};

async function ensureIndexes(d: Db) {
  await Promise.all([
    d.collection<UserDoc>('users').createIndex({ email: 1 }, { unique: true }),
    d.collection<ProjectDoc>('projects').createIndex({ user_id: 1, created_at: -1 }),
    d.collection<SessionDoc>('sessions').createIndex({ project_id: 1, started_at: -1 }),
    d.collection<SessionLogDoc>('session_log').createIndex({ session_id: 1, ts: 1 }),
    d.collection<WorkflowDoc>('workflows').createIndex({ project_id: 1, discovered_at: -1 }),
    d.collection<DocumentDoc>('documents').createIndex({ project_id: 1, uploaded_at: -1 }),
    d.collection<ChatMessageDoc>('chat_messages').createIndex({ project_id: 1, ts: 1 }),
    d.collection<PageSnapshotDoc>('page_snapshots').createIndex({ project_id: 1, capturedAt: -1 }),
    d.collection<PageSnapshotDoc>('page_snapshots').createIndex({ session_id: 1 }),
    d.collection<MapDoc>('maps').createIndex({ project_id: 1, generated_at: -1 }),
    d.collection<MapDoc>('maps').createIndex({ session_id: 1 }),
  ]);
}

export async function cascadeDeleteProject(projectId: string) {
  await Promise.all([
    col.projects().deleteOne({ _id: projectId }),
    col.sessions().deleteMany({ project_id: projectId }),
    col.workflows().deleteMany({ project_id: projectId }),
    col.documents().deleteMany({ project_id: projectId }),
    col.chat().deleteMany({ project_id: projectId }),
    col.snapshots().deleteMany({ project_id: projectId }),
    col.maps().deleteMany({ project_id: projectId }),
  ]);
  // Delete session logs for any sessions in this project (best effort)
  const sessIds = await col
    .sessions()
    .find({ project_id: projectId }, { projection: { _id: 1 } })
    .map((s) => s._id)
    .toArray();
  if (sessIds.length) {
    await col.sessionLog().deleteMany({ session_id: { $in: sessIds } });
  }
}
