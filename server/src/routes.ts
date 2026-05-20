import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { createCipheriv, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { cascadeDeleteProject, col, type ProjectDoc, type QaTaskDoc } from './db.js';
import {
  authMiddleware,
  createUser,
  findUserByEmail,
  localUser,
  signToken,
  verifyPassword,
  type AuthedRequest,
} from './auth.js';
import { runSession } from './agent.js';
import { pauseSession, resumeSession, stopSession, getState, pushHint } from './sessionControl.js';
import { bus } from './bus.js';
import { llmComplete, LlmDisabledError } from './llm.js';
import { ENV } from './env.js';
import {
  isMappingMode,
  DEFAULT_MAPPING_MODE,
  MAPPING_MODES,
  type MappingModeId,
} from './mappingModes.js';

export const api = Router();

// Public catalog of available mapping strategies (no auth required).
api.get('/mapping-modes', (_req, res) => {
  res.json(MAPPING_MODES);
});

// Wrap async handlers so thrown errors reach Express's default error handler.
type AsyncHandler = (req: AuthedRequest, res: Response, next: NextFunction) => Promise<unknown>;
const a = (fn: AsyncHandler) => (req: Request, res: Response, next: NextFunction) =>
  Promise.resolve(fn(req as AuthedRequest, res, next)).catch(next);

// ─── Auth ─────────────────────────────────────────────────────────────
api.post(
  '/auth/signup',
  a(async (req, res) => {
    const parsed = z
      .object({ email: z.string().email(), password: z.string().min(6), name: z.string().min(1) })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    if (await findUserByEmail(parsed.data.email))
      return res.status(409).json({ error: 'email already in use' });
    const user = await createUser(parsed.data.email, parsed.data.password, parsed.data.name);
    res.json({ token: signToken({ id: user.id, email: user.email }), user });
  }),
);

api.post(
  '/auth/login',
  a(async (req, res) => {
    const parsed = z
      .object({ email: z.string().email(), password: z.string().min(1) })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'invalid request' });
    const found = await findUserByEmail(parsed.data.email);
    if (!found || !verifyPassword(parsed.data.password, found.password_hash)) {
      return res.status(401).json({ error: 'invalid credentials' });
    }
    res.json({
      token: signToken({ id: found._id, email: found.email }),
      user: { id: found._id, email: found.email, name: found.name },
    });
  }),
);

api.get(
  '/auth/me',
  authMiddleware,
  a(async (req, res) => {
    const u = await col
      .users()
      .findOne({ _id: req.user!.id }, { projection: { password_hash: 0 } });
    if (!u && req.user!.id === localUser().id) return res.json(localUser());
    if (!u) return res.status(404).json({ error: 'not found' });
    res.json({ id: u._id, email: u.email, name: u.name });
  }),
);

// All routes below require auth
api.use(authMiddleware);

async function assertProject(userId: string, projectId: string) {
  return col.projects().findOne({ _id: projectId, user_id: userId });
}

const taskStatusSchema = z.enum([
  'inbox',
  'in_progress',
  'needs_help',
  'failed',
  'passed',
  'ready_for_developer',
]);
const severitySchema = z.enum(['critical', 'high', 'medium', 'low']);
const confidenceSchema = z.enum(['high', 'medium', 'low']);

function encryptSecret(value: string) {
  const key = scryptSync(ENV.JWT_SECRET, 'mrqa-local-credentials', 32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

function projectJson(p: ProjectDoc) {
  return {
    id: p._id,
    name: p.name,
    url: p.url,
    swatch: p.swatch,
    mappingMode: p.mapping_mode || DEFAULT_MAPPING_MODE,
    testingNotes: p.testing_notes || '',
  };
}

function taskJson(t: QaTaskDoc) {
  return {
    id: t._id,
    projectId: t.project_id,
    title: t.title,
    status: t.status,
    severity: t.severity,
    confidence: t.confidence,
    pageUrl: t.page_url,
    summary: t.summary,
    expectedBehavior: t.expected_behavior,
    actualBehavior: t.actual_behavior,
    reproductionSteps: t.reproduction_steps,
    developerHandoff: t.developer_handoff,
    createdBy: t.created_by,
    assignedAgentRunId: t.assigned_agent_run_id,
    createdAt: t.created_at,
    updatedAt: t.updated_at,
  };
}

function titleFromIssue(text: string) {
  const first = text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/[.!?]/)[0]
    ?.slice(0, 82);
  if (!first) return 'Investigate reported website issue';
  return first.length < text.trim().length ? first : `Investigate: ${first}`;
}

function buildTaskFromChat(project: ProjectDoc, text: string): QaTaskDoc {
  const now = Date.now();
  return {
    _id: randomUUID(),
    project_id: project._id,
    title: titleFromIssue(text),
    status: 'inbox',
    severity: 'medium',
    confidence: 'low',
    page_url: project.url,
    summary: text.trim(),
    expected_behavior: 'Needs confirmation from configured project behavior or user-provided context.',
    actual_behavior: text.trim(),
    reproduction_steps: [
      `Open ${project.url}`,
      'Use the configured project credentials if authentication is required.',
      `Investigate the user report: ${text.trim()}`,
    ],
    developer_handoff:
      'QA intake task created from chat. Agent investigation should add evidence, exact repro steps, and final pass/fail status.',
    created_by: 'agent',
    created_at: now,
    updated_at: now,
  };
}

// ─── Projects ─────────────────────────────────────────────────────────
api.get(
  '/projects',
  a(async (req, res) => {
    const rows = await col
      .projects()
      .find({ user_id: req.user!.id }, { projection: { _id: 1, name: 1, url: 1, swatch: 1, mapping_mode: 1 } })
      .sort({ created_at: -1 })
      .toArray();
    res.json(
      rows.map(projectJson),
    );
  }),
);

api.post(
  '/projects',
  a(async (req, res) => {
    const parsed = z
      .object({
        name: z.string().min(1),
        url: z.string().url(),
        swatch: z.enum(['violet', 'green', 'cyan', 'orange']).default('violet'),
        mappingMode: z.string().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    const mappingMode: MappingModeId = isMappingMode(parsed.data.mappingMode)
      ? parsed.data.mappingMode
      : DEFAULT_MAPPING_MODE;
    const id = randomUUID();
    await col.projects().insertOne({
      _id: id,
      user_id: req.user!.id,
      name: parsed.data.name,
      url: parsed.data.url,
      swatch: parsed.data.swatch,
      mapping_mode: mappingMode,
      created_at: Date.now(),
    });
    res.json({
      id,
      name: parsed.data.name,
      url: parsed.data.url,
      swatch: parsed.data.swatch,
      mappingMode,
      testingNotes: '',
    });
  }),
);

api.get(
  '/projects/:id/settings',
  a(async (req, res) => {
    const project = await assertProject(req.user!.id, req.params.id);
    if (!project) return res.status(404).json({ error: 'not found' });
    const credential = await col.credentials().findOne({
      project_id: project._id,
      account_type: 'default',
      is_active: true,
    });
    res.json({
      project: projectJson(project),
      credential: credential
        ? {
            id: credential._id,
            label: credential.label,
            username: credential.username,
            accountType: credential.account_type,
            configured: true,
            updatedAt: credential.updated_at,
          }
        : null,
    });
  }),
);

api.put(
  '/projects/:id/settings',
  a(async (req, res) => {
    const project = await assertProject(req.user!.id, req.params.id);
    if (!project) return res.status(404).json({ error: 'not found' });
    const parsed = z
      .object({
        name: z.string().min(1),
        url: z.string().url(),
        testingNotes: z.string().max(10_000).optional(),
        credential: z
          .object({
            username: z.string().optional(),
            password: z.string().optional(),
            clear: z.boolean().optional(),
          })
          .optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });

    await col.projects().updateOne(
      { _id: project._id },
      {
        $set: {
          name: parsed.data.name,
          url: parsed.data.url,
          testing_notes: parsed.data.testingNotes || '',
          updated_at: Date.now(),
        },
      },
    );

    if (parsed.data.credential?.clear) {
      await col.credentials().deleteMany({ project_id: project._id, account_type: 'default' });
    } else if (parsed.data.credential?.username || parsed.data.credential?.password) {
      const existing = await col.credentials().findOne({ project_id: project._id, account_type: 'default' });
      const now = Date.now();
      if (existing) {
        await col.credentials().updateOne(
          { _id: existing._id },
          {
            $set: {
              username: parsed.data.credential.username ?? existing.username,
              password_encrypted: parsed.data.credential.password
                ? encryptSecret(parsed.data.credential.password)
                : existing.password_encrypted,
              updated_at: now,
              is_active: true,
            },
          },
        );
      } else {
        await col.credentials().insertOne({
          _id: randomUUID(),
          project_id: project._id,
          label: 'Default account',
          username: parsed.data.credential.username || '',
          password_encrypted: encryptSecret(parsed.data.credential.password || ''),
          account_type: 'default',
          is_active: true,
          created_at: now,
          updated_at: now,
        });
      }
    }

    const next = await assertProject(req.user!.id, req.params.id);
    const credential = await col.credentials().findOne({
      project_id: project._id,
      account_type: 'default',
      is_active: true,
    });
    res.json({
      project: projectJson(next!),
      credential: credential
        ? {
            id: credential._id,
            label: credential.label,
            username: credential.username,
            accountType: credential.account_type,
            configured: true,
            updatedAt: credential.updated_at,
          }
        : null,
    });
  }),
);

api.delete(
  '/projects/:id',
  a(async (req, res) => {
    const owns = await assertProject(req.user!.id, req.params.id);
    if (!owns) return res.status(404).json({ error: 'not found' });
    const sessIds = await col
      .sessions()
      .find({ project_id: req.params.id }, { projection: { _id: 1 } })
      .map((s) => s._id)
      .toArray();
    await cascadeDeleteProject(req.params.id);
    res.json({ ok: true });
  }),
);

// ─── QA Tasks ─────────────────────────────────────────────────────────
api.get(
  '/projects/:id/tasks',
  a(async (req, res) => {
    if (!(await assertProject(req.user!.id, req.params.id))) return res.status(404).json({ error: 'not found' });
    const rows = await col.qaTasks().find({ project_id: req.params.id }).sort({ updated_at: -1 }).toArray();
    res.json(rows.map(taskJson));
  }),
);

api.post(
  '/projects/:id/tasks',
  a(async (req, res) => {
    const project = await assertProject(req.user!.id, req.params.id);
    if (!project) return res.status(404).json({ error: 'not found' });
    const parsed = z
      .object({
        title: z.string().min(1),
        summary: z.string().min(1),
        status: taskStatusSchema.default('inbox'),
        severity: severitySchema.optional(),
        confidence: confidenceSchema.optional(),
        pageUrl: z.string().url().optional(),
        expectedBehavior: z.string().optional(),
        actualBehavior: z.string().optional(),
        reproductionSteps: z.array(z.string()).default([]),
        developerHandoff: z.string().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    const now = Date.now();
    const task: QaTaskDoc = {
      _id: randomUUID(),
      project_id: project._id,
      title: parsed.data.title,
      status: parsed.data.status,
      severity: parsed.data.severity,
      confidence: parsed.data.confidence,
      page_url: parsed.data.pageUrl,
      summary: parsed.data.summary,
      expected_behavior: parsed.data.expectedBehavior,
      actual_behavior: parsed.data.actualBehavior,
      reproduction_steps: parsed.data.reproductionSteps,
      developer_handoff: parsed.data.developerHandoff,
      created_by: 'user',
      created_at: now,
      updated_at: now,
    };
    await col.qaTasks().insertOne(task);
    await col.taskComments().insertOne({
      _id: randomUUID(),
      task_id: task._id,
      project_id: project._id,
      author_type: 'user',
      body: 'Task created manually.',
      created_at: now,
    });
    res.json(taskJson(task));
  }),
);

async function loadOwnedTask(userId: string, taskId: string) {
  const task = await col.qaTasks().findOne({ _id: taskId });
  if (!task) return null;
  const project = await assertProject(userId, task.project_id);
  return project ? task : null;
}

api.patch(
  '/tasks/:id',
  a(async (req, res) => {
    const task = await loadOwnedTask(req.user!.id, req.params.id);
    if (!task) return res.status(404).json({ error: 'not found' });
    const parsed = z
      .object({
        title: z.string().min(1).optional(),
        status: taskStatusSchema.optional(),
        severity: severitySchema.optional(),
        confidence: confidenceSchema.optional(),
        pageUrl: z.string().url().or(z.literal('')).optional(),
        summary: z.string().min(1).optional(),
        expectedBehavior: z.string().optional(),
        actualBehavior: z.string().optional(),
        reproductionSteps: z.array(z.string()).optional(),
        developerHandoff: z.string().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    const update: Partial<QaTaskDoc> = { updated_at: Date.now() };
    if (parsed.data.title !== undefined) update.title = parsed.data.title;
    if (parsed.data.status !== undefined) update.status = parsed.data.status;
    if (parsed.data.severity !== undefined) update.severity = parsed.data.severity;
    if (parsed.data.confidence !== undefined) update.confidence = parsed.data.confidence;
    if (parsed.data.pageUrl !== undefined) update.page_url = parsed.data.pageUrl || undefined;
    if (parsed.data.summary !== undefined) update.summary = parsed.data.summary;
    if (parsed.data.expectedBehavior !== undefined) update.expected_behavior = parsed.data.expectedBehavior;
    if (parsed.data.actualBehavior !== undefined) update.actual_behavior = parsed.data.actualBehavior;
    if (parsed.data.reproductionSteps !== undefined) update.reproduction_steps = parsed.data.reproductionSteps;
    if (parsed.data.developerHandoff !== undefined) update.developer_handoff = parsed.data.developerHandoff;
    await col.qaTasks().updateOne({ _id: task._id }, { $set: update });

    if (parsed.data.status && parsed.data.status !== task.status) {
      await col.taskComments().insertOne({
        _id: randomUUID(),
        task_id: task._id,
        project_id: task.project_id,
        author_type: 'agent',
        body: `Status changed from ${task.status} to ${parsed.data.status}.`,
        created_at: Date.now(),
      });
    }

    const next = await col.qaTasks().findOne({ _id: task._id });
    res.json(taskJson(next!));
  }),
);

api.get(
  '/tasks/:id/comments',
  a(async (req, res) => {
    const task = await loadOwnedTask(req.user!.id, req.params.id);
    if (!task) return res.status(404).json({ error: 'not found' });
    const rows = await col.taskComments().find({ task_id: task._id }).sort({ created_at: 1 }).toArray();
    res.json(
      rows.map((r) => ({
        id: r._id,
        taskId: r.task_id,
        authorType: r.author_type,
        body: r.body,
        createdAt: r.created_at,
      })),
    );
  }),
);

api.post(
  '/tasks/:id/comments',
  a(async (req, res) => {
    const task = await loadOwnedTask(req.user!.id, req.params.id);
    if (!task) return res.status(404).json({ error: 'not found' });
    const parsed = z.object({ body: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'invalid comment' });
    const row = {
      _id: randomUUID(),
      task_id: task._id,
      project_id: task.project_id,
      author_type: 'user' as const,
      body: parsed.data.body,
      created_at: Date.now(),
    };
    await col.taskComments().insertOne(row);
    res.json({ id: row._id, taskId: row.task_id, authorType: row.author_type, body: row.body, createdAt: row.created_at });
  }),
);

api.get(
  '/tasks/:id/evidence',
  a(async (req, res) => {
    const task = await loadOwnedTask(req.user!.id, req.params.id);
    if (!task) return res.status(404).json({ error: 'not found' });
    const rows = await col.evidence().find({ task_id: task._id }).sort({ created_at: -1 }).toArray();
    res.json(
      rows.map((r) => ({
        id: r._id,
        taskId: r.task_id,
        type: r.type,
        url: r.url,
        text: r.text,
        metadata: r.metadata,
        createdAt: r.created_at,
      })),
    );
  }),
);

// ─── Sessions ─────────────────────────────────────────────────────────
api.get(
  '/projects/:id/sessions',
  a(async (req, res) => {
    if (!(await assertProject(req.user!.id, req.params.id)))
      return res.status(404).json({ error: 'not found' });
    const sessions = await col
      .sessions()
      .find({ project_id: req.params.id })
      .sort({ started_at: -1 })
      .toArray();
    res.json(
      sessions.map((s) => ({
        id: s._id,
        prompt: s.prompt,
        status: s.status,
        parallel: s.parallel,
        workflowsFound: s.workflows_found,
        mode: s.mode || DEFAULT_MAPPING_MODE,
        startedAt: s.started_at,
        completedAt: s.completed_at,
      })),
    );
  }),
);

api.get(
  '/sessions/:id',
  a(async (req, res) => {
    const s = await col.sessions().findOne({ _id: req.params.id });
    if (!s) return res.status(404).json({ error: 'not found' });
    const project = await col.projects().findOne({ _id: s.project_id });
    if (!project || project.user_id !== req.user!.id)
      return res.status(404).json({ error: 'not found' });
    const log = await col.sessionLog().find({ session_id: s._id }).sort({ ts: 1 }).toArray();
    res.json({
      id: s._id,
      projectId: s.project_id,
      prompt: s.prompt,
      status: s.status,
      parallel: s.parallel,
      workflowsFound: s.workflows_found,
      mode: s.mode || DEFAULT_MAPPING_MODE,
      startedAt: s.started_at,
      completedAt: s.completed_at,
      log: log.map((l) => ({ id: l._id, ts: l.ts, kind: l.kind, text: l.text })),
    });
  }),
);

api.post(
  '/projects/:id/sessions',
  a(async (req, res) => {
    const project = await assertProject(req.user!.id, req.params.id);
    if (!project) return res.status(404).json({ error: 'not found' });
    const parsed = z
      .object({
        prompt: z.string().min(1),
        url: z.string().url().optional(),
        maxSteps: z.number().int().min(1).max(40).optional(),
        mode: z.string().optional(),
        headless: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    const id = randomUUID();
    const url = parsed.data.url || project.url;
    const mode: MappingModeId = isMappingMode(parsed.data.mode)
      ? parsed.data.mode
      : project.mapping_mode || DEFAULT_MAPPING_MODE;
    await col.sessions().insertOne({
      _id: id,
      project_id: project._id,
      prompt: parsed.data.prompt,
      status: 'running',
      parallel: 1,
      workflows_found: 0,
      mode,
      started_at: Date.now(),
      completed_at: null,
    });
    runSession({
      sessionId: id,
      projectId: project._id,
      url,
      prompt: parsed.data.prompt,
      mode,
      maxSteps: parsed.data.maxSteps,
      headless: parsed.data.headless,
    }).catch((err) => console.error('[runSession]', err));
    res.json({ id, status: 'running', mode });
  }),
);

// ─── Session control ──────────────────────────────────────────────────
async function loadOwnedSession(userId: string, sessionId: string) {
  const s = await col.sessions().findOne({ _id: sessionId });
  if (!s) return null;
  const project = await col.projects().findOne({ _id: s.project_id });
  if (!project || project.user_id !== userId) return null;
  return s;
}

api.post(
  '/sessions/:id/pause',
  a(async (req, res) => {
    const s = await loadOwnedSession(req.user!.id, req.params.id);
    if (!s) return res.status(404).json({ error: 'not found' });
    if (!pauseSession(s._id)) {
      return res.status(409).json({ error: `cannot pause from state ${getState(s._id) ?? s.status}` });
    }
    await col.sessions().updateOne({ _id: s._id }, { $set: { status: 'paused' } });
    bus.publish(`session:${s._id}`, 'status', { status: 'paused' });
    res.json({ ok: true, status: 'paused' });
  }),
);

api.post(
  '/sessions/:id/resume',
  a(async (req, res) => {
    const s = await loadOwnedSession(req.user!.id, req.params.id);
    if (!s) return res.status(404).json({ error: 'not found' });
    if (!resumeSession(s._id)) {
      return res.status(409).json({ error: `cannot resume from state ${getState(s._id) ?? s.status}` });
    }
    await col.sessions().updateOne({ _id: s._id }, { $set: { status: 'running' } });
    bus.publish(`session:${s._id}`, 'status', { status: 'running' });
    res.json({ ok: true, status: 'running' });
  }),
);

api.post(
  '/sessions/:id/stop',
  a(async (req, res) => {
    const s = await loadOwnedSession(req.user!.id, req.params.id);
    if (!s) return res.status(404).json({ error: 'not found' });
    if (!stopSession(s._id)) {
      // Not in registry — likely already finished. Mark stopped if still running in DB.
      if (s.status === 'running' || s.status === 'paused') {
        await col
          .sessions()
          .updateOne({ _id: s._id }, { $set: { status: 'stopped', completed_at: Date.now() } });
        bus.publish(`session:${s._id}`, 'status', { status: 'stopped' });
      }
    }
    res.json({ ok: true, status: 'stopped' });
  }),
);

api.post(
  '/sessions/:id/hint',
  a(async (req, res) => {
    const parsed = z.object({ hint: z.string().min(1).max(500) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'invalid hint' });
    const s = await loadOwnedSession(req.user!.id, req.params.id);
    if (!s) return res.status(404).json({ error: 'not found' });
    if (!pushHint(s._id, parsed.data.hint)) {
      return res.status(409).json({ error: 'session is not live' });
    }
    bus.publish(`session:${s._id}`, 'log', {
      id: randomUUID(),
      ts: Date.now(),
      kind: 'info',
      text: `Operator hint queued: ${parsed.data.hint}`,
    });
    res.json({ ok: true });
  }),
);
// ─── Workflows ────────────────────────────────────────────────────────
api.get(
  '/projects/:id/workflows',
  a(async (req, res) => {
    if (!(await assertProject(req.user!.id, req.params.id)))
      return res.status(404).json({ error: 'not found' });
    const rows = await col
      .workflows()
      .find({ project_id: req.params.id })
      .sort({ discovered_at: -1 })
      .toArray();
    res.json(
      rows.map((r) => ({
        id: r._id,
        title: r.title,
        area: r.area,
        status: r.status,
        platforms: r.platforms,
        roles: r.roles,
        steps: r.steps,
        durationMs: r.duration_ms,
        discoveredAt: r.discovered_at,
        lastRun: r.last_run,
      })),
    );
  }),
);

// ─── Documents ────────────────────────────────────────────────────────
api.get(
  '/projects/:id/documents',
  a(async (req, res) => {
    if (!(await assertProject(req.user!.id, req.params.id)))
      return res.status(404).json({ error: 'not found' });
    const rows = await col
      .documents()
      .find({ project_id: req.params.id }, { projection: { content: 0 } })
      .sort({ uploaded_at: -1 })
      .toArray();
    res.json(
      rows.map((r) => ({
        id: r._id,
        name: r.name,
        kind: r.kind,
        size: r.size,
        uploadedAt: r.uploaded_at,
      })),
    );
  }),
);

api.post(
  '/projects/:id/documents',
  a(async (req, res) => {
    const project = await assertProject(req.user!.id, req.params.id);
    if (!project) return res.status(404).json({ error: 'not found' });
    const parsed = z
      .object({
        name: z.string().min(1),
        kind: z.enum(['PRD', 'Help docs', 'Test plan', 'Design', 'API', 'Other']),
        content: z.string().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    const id = randomUUID();
    const size = parsed.data.content ? `${Math.round(parsed.data.content.length / 1024)} KB` : '0 KB';
    const uploadedAt = Date.now();
    await col.documents().insertOne({
      _id: id,
      project_id: project._id,
      name: parsed.data.name,
      kind: parsed.data.kind,
      size,
      content: parsed.data.content || null,
      uploaded_at: uploadedAt,
    });
    res.json({ id, name: parsed.data.name, kind: parsed.data.kind, size, uploadedAt });
  }),
);

api.delete(
  '/documents/:id',
  a(async (req, res) => {
    const d = await col.documents().findOne({ _id: req.params.id });
    if (!d) return res.status(404).json({ error: 'not found' });
    const project = await col.projects().findOne({ _id: d.project_id });
    if (!project || project.user_id !== req.user!.id)
      return res.status(404).json({ error: 'not found' });
    await col.documents().deleteOne({ _id: req.params.id });
    res.json({ ok: true });
  }),
);

// ─── Chat ─────────────────────────────────────────────────────────────
api.get(
  '/projects/:id/chat',
  a(async (req, res) => {
    if (!(await assertProject(req.user!.id, req.params.id)))
      return res.status(404).json({ error: 'not found' });
    const rows = await col.chat().find({ project_id: req.params.id }).sort({ ts: 1 }).toArray();
    res.json(rows.map((r) => ({ id: r._id, role: r.role, text: r.text, ts: r.ts })));
  }),
);

api.post(
  '/projects/:id/chat',
  a(async (req, res) => {
    const project = await assertProject(req.user!.id, req.params.id);
    if (!project) return res.status(404).json({ error: 'not found' });
    const parsed = z.object({ text: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'invalid' });

    const userMsg = {
      _id: randomUUID(),
      project_id: project._id,
      role: 'user' as const,
      text: parsed.data.text,
      ts: Date.now(),
    };
    await col.chat().insertOne(userMsg);

    const wantsMap =
      /\b(map|explore|crawl|test|run|investigate|reproduce|check|diagnose|verify|inspect)\b/i.test(parsed.data.text) ||
      /\b(broken|bug|not working|doesn'?t work|fails?|error|issue)\b/i.test(parsed.data.text);
    const intakeTask = buildTaskFromChat(project, parsed.data.text);
    let kickedSessionId: string | null = null;
    if (wantsMap) {
      const chatMode: MappingModeId = project.mapping_mode || DEFAULT_MAPPING_MODE;
      kickedSessionId = randomUUID();
      intakeTask.status = 'in_progress';
      intakeTask.assigned_agent_run_id = kickedSessionId;
      intakeTask.updated_at = Date.now();
      await col.sessions().insertOne({
        _id: kickedSessionId,
        project_id: project._id,
        prompt: parsed.data.text,
        status: 'running',
        parallel: 1,
        workflows_found: 0,
        mode: chatMode,
        started_at: Date.now(),
        completed_at: null,
      });
      runSession({
        sessionId: kickedSessionId,
        projectId: project._id,
        url: project.url,
        prompt: parsed.data.text,
        mode: chatMode,
      }).catch((err) => console.error('[chat→runSession]', err));
    }
    await col.qaTasks().insertOne(intakeTask);
    await col.taskComments().insertOne({
      _id: randomUUID(),
      task_id: intakeTask._id,
      project_id: project._id,
      author_type: 'agent',
      body: wantsMap
        ? 'Created from chat intake and moved to In Progress because a live investigation started.'
        : 'Created from chat intake. This is ready for focused QA investigation and can be moved as evidence is added.',
      created_at: Date.now(),
    });

    // Gather project context for the assistant
    const [recentWorkflows, recentSessions, docs, history] = await Promise.all([
      col
        .workflows()
        .find({ project_id: project._id }, { projection: { title: 1, area: 1, status: 1 } })
        .sort({ discovered_at: -1 })
        .limit(15)
        .toArray(),
      col
        .sessions()
        .find(
          { project_id: project._id },
          { projection: { prompt: 1, status: 1, workflows_found: 1, started_at: 1 } },
        )
        .sort({ started_at: -1 })
        .limit(5)
        .toArray(),
      col
        .documents()
        .find(
          { project_id: project._id, content: { $ne: null } },
          { projection: { name: 1, kind: 1, content: 1 } },
        )
        .limit(4)
        .toArray(),
      col.chat().find({ project_id: project._id }).sort({ ts: -1 }).limit(12).toArray(),
    ]);

    const docsBlock = docs
      .map((d) => `## ${d.name} (${d.kind})\n${(d.content || '').slice(0, 1500)}`)
      .join('\n\n')
      .slice(0, 4000);

    const projectContext = [
      `Project: ${project.name}`,
      `Target URL: ${project.url}`,
      recentWorkflows.length
        ? `Workflows mapped so far (${recentWorkflows.length}):\n` +
          recentWorkflows
            .slice(0, 10)
            .map((w) => `- ${w.title} [${w.area}, ${w.status}]`)
            .join('\n')
        : 'No workflows mapped yet.',
      recentSessions.length
        ? `Recent sessions:\n` +
          recentSessions
            .map(
              (s) =>
                `- "${s.prompt}" [${s.status}, ${s.workflows_found} workflows, ${new Date(s.started_at).toISOString()}]`,
            )
            .join('\n')
        : 'No sessions run yet.',
      docsBlock ? `Uploaded documents (excerpts):\n${docsBlock}` : 'No documents uploaded.',
      kickedSessionId
        ? `\nThe user's last message triggered a new exploration session against ${project.url}. It is now running in the background.`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const system = `You are MrQA, an AI QA assistant. You help the user understand and test their web application.
You have access to project context (target URL, mapped workflows, past exploration sessions, uploaded documents).
Be concise (1-4 short paragraphs unless the user asks for detail). Reference specific workflows or docs by name when relevant.
If the user asks you to investigate, reproduce, diagnose, test, run, check, map, explore, or reports a likely bug, a Playwright session has already been started for them — confirm that the center Live Agent View will show the browser frames and process log while evidence is added.
If you don't know something, say so. Do not invent workflows that aren't in the context.
The latest user message has also been converted into a QA intake task. Mention that task and keep the next step practical.

PROJECT CONTEXT:
${projectContext}`;

    // History is newest-first; reverse and skip the just-inserted user message (it's last after reverse).
    const orderedHistory = history.reverse().slice(0, -1);
    const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
      { role: 'system', content: system },
      ...orderedHistory.map((m) => ({
        role: (m.role === 'agent' ? 'assistant' : 'user') as 'assistant' | 'user',
        content: m.text,
      })),
      { role: 'user', content: parsed.data.text },
    ];

    let agentText: string;
    try {
      agentText = (await llmComplete({ messages, temperature: 0.4, maxTokens: 500 })).trim();
      if (!agentText) throw new Error('empty response');
    } catch (err) {
      if (err instanceof LlmDisabledError) {
        agentText = kickedSessionId
          ? `Created QA task "${intakeTask.title}" and started a live investigation against ${project.url}. Watch the center Live Agent View for browser frames, actions, and evidence events.`
          : `Created QA task "${intakeTask.title}" in Inbox. Add screenshots, video, or expected behavior and I can tighten the repro details.`;
      } else {
        console.warn('[chat] LLM failed:', (err as Error).message);
        agentText = kickedSessionId
          ? `Created QA task "${intakeTask.title}" and started a live investigation against ${project.url}. Watch the center Live Agent View while it runs. (LLM error: ${(err as Error).message})`
          : `Created QA task "${intakeTask.title}" in Inbox. I couldn't reach the language model just now, so the task uses the raw chat report.`;
      }
    }

    const agentMsg = {
      _id: randomUUID(),
      project_id: project._id,
      role: 'agent' as const,
      text: agentText,
      ts: Date.now() + 1,
    };
    await col.chat().insertOne(agentMsg);

    res.json({
      user: { id: userMsg._id, role: userMsg.role, text: userMsg.text, ts: userMsg.ts },
      agent: { id: agentMsg._id, role: agentMsg.role, text: agentMsg.text, ts: agentMsg.ts },
      sessionId: kickedSessionId,
      task: taskJson(intakeTask),
    });
  }),
);

// ─── Snapshots ────────────────────────────────────────────────────────
api.get(
  '/projects/:id/snapshots',
  a(async (req, res) => {
    if (!(await assertProject(req.user!.id, req.params.id)))
      return res.status(404).json({ error: 'not found' });
    const rows = await col
      .snapshots()
      .find(
        { project_id: req.params.id },
        { projection: { html: 0, textPreview: 0, extras: 0 } },
      )
      .sort({ capturedAt: -1 })
      .limit(200)
      .toArray();
    res.json(
      rows.map((r) => ({
        id: r._id,
        sessionId: r.session_id,
        url: r.url,
        title: r.title,
        capturedAt: r.capturedAt,
        stats: r.stats,
        linkCount: r.links?.length || 0,
        formCount: r.forms?.length || 0,
        imageCount: r.images?.length || 0,
      })),
    );
  }),
);

api.get(
  '/sessions/:id/snapshots',
  a(async (req, res) => {
    const s = await col.sessions().findOne({ _id: req.params.id });
    if (!s) return res.status(404).json({ error: 'not found' });
    const owns = await assertProject(req.user!.id, s.project_id);
    if (!owns) return res.status(404).json({ error: 'not found' });
    const rows = await col
      .snapshots()
      .find({ session_id: req.params.id }, { projection: { html: 0, textPreview: 0, extras: 0 } })
      .sort({ capturedAt: 1 })
      .toArray();
    res.json(
      rows.map((r) => ({
        id: r._id,
        sessionId: r.session_id,
        url: r.url,
        title: r.title,
        capturedAt: r.capturedAt,
        stats: r.stats,
        linkCount: r.links?.length || 0,
        formCount: r.forms?.length || 0,
        imageCount: r.images?.length || 0,
      })),
    );
  }),
);

api.get(
  '/snapshots/:id',
  a(async (req, res) => {
    const snap = await col.snapshots().findOne({ _id: req.params.id });
    if (!snap) return res.status(404).json({ error: 'not found' });
    const owns = await assertProject(req.user!.id, snap.project_id);
    if (!owns) return res.status(404).json({ error: 'not found' });
    res.json({
      id: snap._id,
      sessionId: snap.session_id,
      projectId: snap.project_id,
      url: snap.url,
      title: snap.title,
      capturedAt: snap.capturedAt,
      html: snap.html,
      textPreview: snap.textPreview,
      links: snap.links,
      forms: snap.forms,
      buttons: snap.buttons,
      headings: snap.headings,
      images: snap.images,
      meta: snap.meta,
      scripts: snap.scripts,
      stylesheets: snap.stylesheets,
      inputs: snap.inputs,
      iframes: snap.iframes,
      stats: snap.stats,
      extras: snap.extras || null,
    });
  }),
);

// ─── Maps ─────────────────────────────────────────────────────────────
api.get(
  '/projects/:id/maps',
  a(async (req, res) => {
    if (!(await assertProject(req.user!.id, req.params.id)))
      return res.status(404).json({ error: 'not found' });
    const rows = await col
      .maps()
      .find({ project_id: req.params.id }, { projection: { data: 0 } })
      .sort({ generated_at: -1 })
      .limit(500)
      .toArray();
    res.json(
      rows.map((r) => ({
        id: r._id,
        sessionId: r.session_id,
        kind: r.kind,
        title: r.title,
        description: r.description,
        generatedBy: r.generated_by,
        generatedAt: r.generated_at,
      })),
    );
  }),
);

api.get(
  '/sessions/:id/maps',
  a(async (req, res) => {
    const s = await col.sessions().findOne({ _id: req.params.id });
    if (!s) return res.status(404).json({ error: 'not found' });
    const owns = await assertProject(req.user!.id, s.project_id);
    if (!owns) return res.status(404).json({ error: 'not found' });
    const rows = await col
      .maps()
      .find({ session_id: req.params.id }, { projection: { data: 0 } })
      .sort({ generated_at: 1 })
      .toArray();
    res.json(
      rows.map((r) => ({
        id: r._id,
        sessionId: r.session_id,
        kind: r.kind,
        title: r.title,
        description: r.description,
        generatedBy: r.generated_by,
        generatedAt: r.generated_at,
      })),
    );
  }),
);

api.get(
  '/maps/:id',
  a(async (req, res) => {
    const m = await col.maps().findOne({ _id: req.params.id });
    if (!m) return res.status(404).json({ error: 'not found' });
    const owns = await assertProject(req.user!.id, m.project_id);
    if (!owns) return res.status(404).json({ error: 'not found' });
    res.json({
      id: m._id,
      sessionId: m.session_id,
      projectId: m.project_id,
      kind: m.kind,
      title: m.title,
      description: m.description,
      generatedBy: m.generated_by,
      data: m.data,
      generatedAt: m.generated_at,
    });
  }),
);
