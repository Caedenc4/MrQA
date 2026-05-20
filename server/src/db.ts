import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MappingModeId } from './mappingModes.js';

type Primitive = string | number | boolean | null | undefined;
type FilterValue =
  | Primitive
  | Primitive[]
  | { $in?: Primitive[]; $ne?: Primitive };
type Filter<T> = Partial<Record<keyof T | string, FilterValue>>;
type Projection<T> = Partial<Record<keyof T | string, 0 | 1>>;
type Sort<T> = Partial<Record<keyof T | string, 1 | -1>>;

interface FindOptions<T> {
  projection?: Projection<T>;
}

interface Update<T> {
  $set?: Partial<T>;
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const databaseDir = path.join(rootDir, 'database');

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
  testing_notes?: string;
  created_at: number;
  updated_at?: number;
}

export interface CredentialDoc {
  _id: string;
  project_id: string;
  label: string;
  username: string;
  password_encrypted: string;
  account_type: 'default' | 'low_tier' | 'mid_tier' | 'high_tier' | 'admin' | 'custom';
  is_active: boolean;
  created_at: number;
  updated_at: number;
}

export interface QaTaskDoc {
  _id: string;
  project_id: string;
  title: string;
  status: 'inbox' | 'in_progress' | 'needs_help' | 'failed' | 'passed' | 'ready_for_developer';
  severity?: 'critical' | 'high' | 'medium' | 'low';
  confidence?: 'high' | 'medium' | 'low';
  page_url?: string;
  summary: string;
  expected_behavior?: string;
  actual_behavior?: string;
  reproduction_steps: string[];
  developer_handoff?: string;
  created_by: 'user' | 'agent';
  assigned_agent_run_id?: string;
  created_at: number;
  updated_at: number;
}

export interface EvidenceDoc {
  _id: string;
  task_id: string;
  project_id: string;
  type: 'screenshot' | 'annotated_screenshot' | 'video' | 'console_log' | 'network_log' | 'dom_snapshot' | 'note';
  url?: string;
  text?: string;
  metadata?: Record<string, unknown>;
  created_at: number;
}

export interface TaskCommentDoc {
  _id: string;
  task_id: string;
  project_id: string;
  author_type: 'user' | 'agent';
  body: string;
  created_at: number;
}

export interface SessionDoc {
  _id: string;
  project_id: string;
  prompt: string;
  status: 'running' | 'paused' | 'completed' | 'queued' | 'failed' | 'stopped';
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

class JsonCursor<T extends { _id: string }> {
  private rows: T[];

  constructor(rows: T[], private projection?: Projection<T>) {
    this.rows = [...rows];
  }

  sort(spec: Sort<T>) {
    const entries = Object.entries(spec) as Array<[string, 1 | -1]>;
    this.rows.sort((a, b) => {
      for (const [key, dir] of entries) {
        const av = (a as Record<string, Primitive>)[key];
        const bv = (b as Record<string, Primitive>)[key];
        if (av === bv) continue;
        if (av == null) return 1;
        if (bv == null) return -1;
        return av > bv ? dir : -dir;
      }
      return 0;
    });
    return this;
  }

  limit(count: number) {
    this.rows = this.rows.slice(0, count);
    return this;
  }

  map<U>(fn: (row: T) => U) {
    return new JsonMappedCursor(this.rows.map(fn));
  }

  async toArray() {
    return this.rows.map((row) => project(row, this.projection));
  }
}

class JsonMappedCursor<T> {
  constructor(private rows: T[]) {}

  async toArray() {
    return [...this.rows];
  }
}

class JsonCollection<T extends { _id: string }> {
  private queue = Promise.resolve();

  constructor(private name: string) {}

  async createIndex() {
    return `${this.name}_noop_index`;
  }

  async findOne(filter: Filter<T>, opts?: FindOptions<T>) {
    const rows = await this.read();
    const found = rows.find((row) => matches(row, filter));
    return found ? project(found, opts?.projection) : null;
  }

  find(filter: Filter<T> = {}, opts?: FindOptions<T>) {
    return new JsonCursor(this.cachedRead(filter), opts?.projection);
  }

  async insertOne(doc: T) {
    await this.mutate((rows) => {
      rows.push(doc);
      return rows;
    });
    return { insertedId: doc._id };
  }

  async updateOne(filter: Filter<T>, update: Update<T>) {
    let matchedCount = 0;
    let modifiedCount = 0;
    await this.mutate((rows) => {
      const index = rows.findIndex((row) => matches(row, filter));
      if (index === -1) return rows;
      matchedCount = 1;
      rows[index] = { ...rows[index], ...(update.$set || {}) };
      modifiedCount = 1;
      return rows;
    });
    return { matchedCount, modifiedCount };
  }

  async deleteOne(filter: Filter<T>) {
    let deletedCount = 0;
    await this.mutate((rows) => {
      const index = rows.findIndex((row) => matches(row, filter));
      if (index === -1) return rows;
      rows.splice(index, 1);
      deletedCount = 1;
      return rows;
    });
    return { deletedCount };
  }

  async deleteMany(filter: Filter<T>) {
    let deletedCount = 0;
    await this.mutate((rows) => {
      const keep = rows.filter((row) => {
        const hit = matches(row, filter);
        if (hit) deletedCount++;
        return !hit;
      });
      return keep;
    });
    return { deletedCount };
  }

  private cachedRead(filter: Filter<T>) {
    const file = fileFor(this.name);
    let rows: T[] = [];
    try {
      const raw = requireReadFile(file);
      rows = JSON.parse(raw) as T[];
    } catch {
      rows = [];
    }
    return rows.filter((row) => matches(row, filter));
  }

  private async read() {
    try {
      const raw = await readFile(fileFor(this.name), 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }

  private async mutate(fn: (rows: T[]) => T[]) {
    this.queue = this.queue.then(async () => {
      const rows = await this.read();
      const next = fn(rows);
      await mkdir(databaseDir, { recursive: true });
      await writeFile(fileFor(this.name), `${JSON.stringify(next, null, 2)}\n`, 'utf8');
    });
    return this.queue;
  }
}

function requireReadFile(file: string) {
  // Synchronous reads keep the cursor API compatible with Mongo's chainable
  // style without making every call site await before sort/limit/map.
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '[]';
  }
}

function fileFor(name: string) {
  return path.join(databaseDir, `${name}.json`);
}

function matches<T extends { _id: string }>(row: T, filter: Filter<T>) {
  return Object.entries(filter).every(([key, expected]) => {
    const actual = (row as Record<string, Primitive>)[key];
    if (isOperator(expected)) {
      if (expected.$in && !expected.$in.includes(actual)) return false;
      if ('$ne' in expected && actual === expected.$ne) return false;
      return true;
    }
    if (Array.isArray(expected)) return expected.includes(actual);
    return actual === expected;
  });
}

function isOperator(value: FilterValue): value is { $in?: Primitive[]; $ne?: Primitive } {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function project<T extends { _id: string }>(row: T, projection?: Projection<T>) {
  if (!projection) return { ...row } as T;
  const entries = Object.entries(projection);
  const includes = entries.filter(([, v]) => v === 1).map(([k]) => k);
  if (includes.length) {
    const out: Record<string, unknown> = {};
    for (const key of includes) out[key] = (row as Record<string, unknown>)[key];
    return out as T;
  }
  const out = { ...row } as Record<string, unknown>;
  for (const [key, value] of entries) {
    if (value === 0) delete out[key];
  }
  return out as T;
}

const collections = {
  users: new JsonCollection<UserDoc>('users'),
  projects: new JsonCollection<ProjectDoc>('projects'),
  credentials: new JsonCollection<CredentialDoc>('credentials'),
  qaTasks: new JsonCollection<QaTaskDoc>('qa_tasks'),
  evidence: new JsonCollection<EvidenceDoc>('evidence'),
  taskComments: new JsonCollection<TaskCommentDoc>('task_comments'),
  sessions: new JsonCollection<SessionDoc>('sessions'),
  sessionLog: new JsonCollection<SessionLogDoc>('session_log'),
  workflows: new JsonCollection<WorkflowDoc>('workflows'),
  documents: new JsonCollection<DocumentDoc>('documents'),
  chat: new JsonCollection<ChatMessageDoc>('chat_messages'),
  snapshots: new JsonCollection<PageSnapshotDoc>('page_snapshots'),
  maps: new JsonCollection<MapDoc>('maps'),
};

export async function connectDb() {
  await mkdir(databaseDir, { recursive: true });
  await Promise.all(Object.keys(collections).map(async (name) => {
    const file = fileFor(name);
    try {
      await readFile(file, 'utf8');
    } catch {
      await writeFile(file, '[]\n', 'utf8');
    }
  }));
  return { path: databaseDir };
}

export function db() {
  return { path: databaseDir };
}

export const col = {
  users: () => collections.users,
  projects: () => collections.projects,
  credentials: () => collections.credentials,
  qaTasks: () => collections.qaTasks,
  evidence: () => collections.evidence,
  taskComments: () => collections.taskComments,
  sessions: () => collections.sessions,
  sessionLog: () => collections.sessionLog,
  workflows: () => collections.workflows,
  documents: () => collections.documents,
  chat: () => collections.chat,
  snapshots: () => collections.snapshots,
  maps: () => collections.maps,
};

export async function cascadeDeleteProject(projectId: string) {
  const sessIds = await col
    .sessions()
    .find({ project_id: projectId }, { projection: { _id: 1 } })
    .map((s) => s._id)
    .toArray();

  const taskIds = await col
    .qaTasks()
    .find({ project_id: projectId }, { projection: { _id: 1 } })
    .map((t) => t._id)
    .toArray();

  await Promise.all([
    col.projects().deleteOne({ _id: projectId }),
    col.credentials().deleteMany({ project_id: projectId }),
    col.qaTasks().deleteMany({ project_id: projectId }),
    col.evidence().deleteMany({ project_id: projectId }),
    col.taskComments().deleteMany({ project_id: projectId }),
    col.sessions().deleteMany({ project_id: projectId }),
    col.workflows().deleteMany({ project_id: projectId }),
    col.documents().deleteMany({ project_id: projectId }),
    col.chat().deleteMany({ project_id: projectId }),
    col.snapshots().deleteMany({ project_id: projectId }),
    col.maps().deleteMany({ project_id: projectId }),
    sessIds.length ? col.sessionLog().deleteMany({ session_id: { $in: sessIds } }) : Promise.resolve(),
    taskIds.length ? col.evidence().deleteMany({ task_id: { $in: taskIds } }) : Promise.resolve(),
    taskIds.length ? col.taskComments().deleteMany({ task_id: { $in: taskIds } }) : Promise.resolve(),
  ]);
}
