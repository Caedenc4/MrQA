import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { col } from './db.js';
import {
  authMiddleware,
  createUser,
  findUserByEmail,
  signToken,
  verifyPassword,
  type AuthedRequest,
} from './auth.js';
import { runSession } from './agent.js';
import { llmComplete, LlmDisabledError } from './llm.js';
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
    if (!u) return res.status(404).json({ error: 'not found' });
    res.json({ id: u._id, email: u.email, name: u.name });
  }),
);

// All routes below require auth
api.use(authMiddleware);

async function assertProject(userId: string, projectId: string) {
  return col.projects().findOne({ _id: projectId, user_id: userId });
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
      rows.map((r) => ({
        id: r._id,
        name: r.name,
        url: r.url,
        swatch: r.swatch,
        mappingMode: r.mapping_mode || DEFAULT_MAPPING_MODE,
      })),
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
    await Promise.all([
      col.projects().deleteOne({ _id: req.params.id }),
      col.sessions().deleteMany({ project_id: req.params.id }),
      col.workflows().deleteMany({ project_id: req.params.id }),
      col.documents().deleteMany({ project_id: req.params.id }),
      col.chat().deleteMany({ project_id: req.params.id }),
      sessIds.length
        ? col.sessionLog().deleteMany({ session_id: { $in: sessIds } })
        : Promise.resolve(),
    ]);
    res.json({ ok: true });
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
    }).catch((err) => console.error('[runSession]', err));
    res.json({ id, status: 'running', mode });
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

    const wantsMap = /\b(map|explore|crawl|test|run)\b/i.test(parsed.data.text);
    let kickedSessionId: string | null = null;
    if (wantsMap) {
      const chatMode: MappingModeId = project.mapping_mode || DEFAULT_MAPPING_MODE;
      kickedSessionId = randomUUID();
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
If the user asks you to "map", "explore", "crawl", "test", or "run", a Playwright session has already been started for them — confirm and tell them to watch the Sessions view.
If you don't know something, say so. Do not invent workflows that aren't in the context.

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
          ? `Starting an exploration session against ${project.url}. Watch the Sessions view for live progress. (LLM chat is disabled — set OPENAI_API_KEY in server/.env to enable conversational replies.)`
          : `Received. (LLM chat is disabled — set OPENAI_API_KEY in server/.env to enable conversational replies.)`;
      } else {
        console.warn('[chat] LLM failed:', (err as Error).message);
        agentText = kickedSessionId
          ? `Starting an exploration session against ${project.url}. (LLM error: ${(err as Error).message})`
          : `Sorry — I couldn't reach the language model just now. (${(err as Error).message})`;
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
