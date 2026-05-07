import { chromium, type Browser, type BrowserContext, type Page, type Response } from 'playwright';
import { randomUUID } from 'node:crypto';
import { col } from './db.js';
import { bus } from './bus.js';
import { planNextStep } from './planner.js';
import {
  capturePageSnapshot,
  captureScreenshot,
  captureStorage,
  captureComputedStyles,
  captureManifest,
  safeReadBody,
  type PageSnapshot,
  type SnapshotExtras,
} from './snapshots.js';
import { generateAllMaps } from './maps.js';
import { llmComplete, LlmDisabledError } from './llm.js';
import { getMode, type MappingModeId, type MappingTweaks } from './mappingModes.js';
import { ENV } from './env.js';

interface RunOpts {
  sessionId: string;
  projectId: string;
  url: string;
  prompt: string;
  mode: MappingModeId;
  maxSteps?: number;
}

interface DiscoveredStep {
  id: string;
  action: string;
  selector?: string;
  expected?: string;
}

let sharedBrowser: Browser | null = null;
async function getBrowser(): Promise<Browser> {
  if (sharedBrowser && sharedBrowser.isConnected()) return sharedBrowser;
  sharedBrowser = await chromium.launch({ headless: true });
  return sharedBrowser;
}

function log(sessionId: string, kind: string, text: string) {
  const entry = { _id: randomUUID(), session_id: sessionId, ts: Date.now(), kind, text };
  col
    .sessionLog()
    .insertOne(entry)
    .catch((err) => console.error('[session log insert]', err));
  bus.publish(`session:${sessionId}`, 'log', { id: entry._id, ts: entry.ts, kind, text });
}

async function summarizeElements(page: Page) {
  return await page.evaluate(() => {
    const SEL = 'a[href], button, [role="button"], [role="link"], input[type="submit"]';
    const all = Array.from(document.querySelectorAll<HTMLElement>(SEL));
    const visible = all.filter((el) => {
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      return rect.width > 4 && rect.height > 4 && style.visibility !== 'hidden' && style.display !== 'none';
    });
    return visible.slice(0, 80).map((el, index) => ({
      index,
      tag: el.tagName.toLowerCase(),
      text: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 80),
      role: el.getAttribute('role') || undefined,
      href: (el as HTMLAnchorElement).href || undefined,
    }));
  });
}

async function clickByIndex(page: Page, index: number): Promise<string | null> {
  return await page.evaluate((idx) => {
    const SEL = 'a[href], button, [role="button"], [role="link"], input[type="submit"]';
    const all = Array.from(document.querySelectorAll<HTMLElement>(SEL));
    const visible = all.filter((el) => {
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      return rect.width > 4 && rect.height > 4 && style.visibility !== 'hidden' && style.display !== 'none';
    });
    const el = visible[idx];
    if (!el) return null;
    const tag = el.tagName.toLowerCase();
    const text = (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 80);
    el.scrollIntoView({ block: 'center' });
    el.click();
    return `${tag}${text ? ` "${text}"` : ''}`;
  }, index);
}

async function persistWorkflow(opts: {
  projectId: string;
  sessionId: string;
  title: string;
  area: string;
  steps: DiscoveredStep[];
  durationMs: number;
}) {
  const id = randomUUID();
  await col.workflows().insertOne({
    _id: id,
    project_id: opts.projectId,
    session_id: opts.sessionId,
    title: opts.title,
    area: opts.area,
    status: 'mapped',
    platforms: ['web'],
    roles: ['guest'],
    steps: opts.steps,
    duration_ms: opts.durationMs,
    discovered_at: Date.now(),
    last_run: 'just now',
  });
  bus.publish(`session:${opts.sessionId}`, 'workflow', { id, title: opts.title });
  bus.publish(`project:${opts.projectId}`, 'workflow', { id, title: opts.title });
  return id;
}

async function persistSnapshot(
  projectId: string,
  sessionId: string,
  snap: PageSnapshot,
  extras?: SnapshotExtras,
) {
  const id = randomUUID();
  await col.snapshots().insertOne({
    _id: id,
    project_id: projectId,
    session_id: sessionId,
    ...snap,
    extras: extras ? (extras as unknown as Record<string, unknown>) : undefined,
  });
  bus.publish(`session:${sessionId}`, 'snapshot', {
    id,
    url: snap.url,
    title: snap.title,
    htmlBytes: snap.stats.htmlBytes,
    extraKinds: extras ? Object.keys(extras) : [],
  });
  return id;
}

async function markFailed(sessionId: string, msg: string) {
  log(sessionId, 'error', msg);
  await col
    .sessions()
    .updateOne({ _id: sessionId }, { $set: { status: 'failed', completed_at: Date.now() } });
  bus.publish(`session:${sessionId}`, 'status', { status: 'failed' });
}

async function markCompleted(sessionId: string, workflowsFound: number, summary: string) {
  await col.sessions().updateOne(
    { _id: sessionId },
    { $set: { status: 'completed', completed_at: Date.now(), workflows_found: workflowsFound } },
  );
  bus.publish(`session:${sessionId}`, 'status', { status: 'completed', workflowsFound });
  log(sessionId, 'info', summary);
}

// ── Mode dispatcher ──────────────────────────────────────────────────

export async function runSession(opts: RunOpts) {
  const meta = getMode(opts.mode);
  log(opts.sessionId, 'info', `Mode: ${meta.label} (${meta.id}) — family=${meta.family}`);
  try {
    if (meta.family === 'docs') return await runDocsMode(opts, meta.tweaks || {});
    if (meta.family === 'flow') return await runFlowMode(opts, meta.tweaks || {});
    if (meta.family === 'crawl') return await runCrawlMode(opts);
    return await runPlaywrightMode(opts, meta.tweaks || {});
  } catch (err) {
    await markFailed(opts.sessionId, `Run failed: ${(err as Error).message}`);
  }
}

// ── Playwright family ────────────────────────────────────────────────

async function runPlaywrightMode(opts: RunOpts, tweaks: MappingTweaks) {
  const { sessionId, projectId, url, prompt, mode } = opts;
  const maxSteps = tweaks.maxSteps ?? opts.maxSteps ?? 12;
  log(sessionId, 'info', `Agent starting: ${url}`);

  const docsRows = await col
    .documents()
    .find({ project_id: projectId, content: { $ne: null } }, { projection: { name: 1, content: 1 } })
    .limit(5)
    .toArray();
  const docsContext = docsRows.map((d) => `# ${d.name}\n${d.content}`).join('\n\n');
  let goal = prompt;
  if (mode === 'hybrid' && docsContext) goal = `${prompt}\n\nFocus on features mentioned in the docs.`;
  if (tweaks.goalPrefix) goal = `${tweaks.goalPrefix}\n\n${goal}`;

  const browser = await getBrowser();
  const ctx = await browser.newContext({
    viewport: tweaks.viewport || { width: 1280, height: 800 },
    isMobile: !!tweaks.mobile,
    hasTouch: !!tweaks.mobile,
    colorScheme: tweaks.colorScheme || 'light',
  });
  const page = await ctx.newPage();

  // ── Network capture (per-page, reset on URL change) ────────────
  let pageNetwork: NonNullable<SnapshotExtras['network']> = [];
  let pageCss: NonNullable<SnapshotExtras['cssBodies']> = [];
  let pageJs: NonNullable<SnapshotExtras['jsBodies']> = [];
  let pageDownloads: NonNullable<SnapshotExtras['downloads']> = [];
  const downloadRe = tweaks.downloadMatching ? new RegExp(tweaks.downloadMatching, 'i') : null;
  const wantTypes = tweaks.resourceTypes ? new Set(tweaks.resourceTypes) : null;

  const resetCapture = () => {
    pageNetwork = [];
    pageCss = [];
    pageJs = [];
    pageDownloads = [];
  };

  page.on('response', async (resp: Response) => {
    try {
      const req = resp.request();
      const rt = req.resourceType();
      if (wantTypes && !wantTypes.has(rt)) {
        // still record if matches downloadRe
        if (!downloadRe || !downloadRe.test(resp.url())) {
          if (tweaks.recordNetwork) {
            pageNetwork.push({ url: resp.url(), method: req.method(), status: resp.status(), resourceType: rt });
          }
          return;
        }
      }
      const headers = tweaks.collectHeaders ? resp.headers() : undefined;
      let bytes: number | undefined;
      if (tweaks.recordNetwork || tweaks.collectHeaders) {
        const cl = resp.headers()['content-length'];
        if (cl) bytes = parseInt(cl, 10);
        pageNetwork.push({ url: resp.url(), method: req.method(), status: resp.status(), resourceType: rt, sizeBytes: bytes, headers });
      }
      if (tweaks.collectCss && rt === 'stylesheet') {
        const got = await safeReadBody(resp.body());
        if (got) pageCss.push({ url: resp.url(), body: got.body, bytes: got.bytes });
      }
      if (tweaks.collectJs && rt === 'script') {
        const got = await safeReadBody(resp.body());
        if (got) pageJs.push({ url: resp.url(), body: got.body, bytes: got.bytes });
      }
      if (downloadRe && downloadRe.test(resp.url())) {
        const ct = resp.headers()['content-type'];
        let bytes2 = 0;
        try {
          const buf = await resp.body();
          bytes2 = buf.length;
        } catch {
          /* ignore */
        }
        pageDownloads.push({ url: resp.url(), bytes: bytes2, contentType: ct });
      }
    } catch {
      /* ignore listener errors */
    }
  });

  let workflowsFound = 0;
  const recentUrls: string[] = [];
  const currentSteps: DiscoveredStep[] = [];
  const flowStart = Date.now();
  const sessionEdges: Array<{ from: string; to: string; via: string }> = [];
  const visitedUrls = new Set<string>();

  const captureCurrent = async (hostUrl: string) => {
    try {
      const snap = await capturePageSnapshot(page, hostUrl);
      if (visitedUrls.has(snap.url)) return;
      visitedUrls.add(snap.url);
      const extras: SnapshotExtras = {};
      if (tweaks.screenshot) {
        const shot = await captureScreenshot(page, false);
        if (shot) extras.screenshot = shot;
      }
      if (tweaks.fullPageScreenshot) {
        const shot = await captureScreenshot(page, true);
        if (shot) extras.fullPageScreenshot = shot;
      }
      if (tweaks.collectStorage) {
        Object.assign(extras, await captureStorage(page, ctx));
      }
      if (tweaks.collectComputedStyles) {
        Object.assign(extras, await captureComputedStyles(page));
      }
      if (mode === 'favicon_manifest') {
        const m = await captureManifest(page, hostUrl);
        if (m) extras.manifest = m;
      }
      if (pageNetwork.length) extras.network = pageNetwork.slice(0, 500);
      if (pageCss.length) extras.cssBodies = pageCss;
      if (pageJs.length) extras.jsBodies = pageJs;
      if (pageDownloads.length) extras.downloads = pageDownloads;
      const hasExtras = Object.keys(extras).length > 0;
      await persistSnapshot(projectId, sessionId, snap, hasExtras ? extras : undefined);
      const extraSummary: string[] = [];
      if (extras.screenshot) extraSummary.push('screenshot');
      if (extras.fullPageScreenshot) extraSummary.push('full-page-shot');
      if (extras.cssBodies?.length) extraSummary.push(`${extras.cssBodies.length} css`);
      if (extras.jsBodies?.length) extraSummary.push(`${extras.jsBodies.length} js`);
      if (extras.network?.length) extraSummary.push(`${extras.network.length} net`);
      if (extras.cookies?.length) extraSummary.push(`${extras.cookies.length} cookies`);
      if (extras.downloads?.length) extraSummary.push(`${extras.downloads.length} downloads`);
      log(
        sessionId,
        'snapshot',
        `Captured ${snap.url} — ${snap.stats.htmlBytes}B, ${snap.links.length} links${extraSummary.length ? ` (+${extraSummary.join(', ')})` : ''}`,
      );
    } catch (err) {
      log(sessionId, 'error', `Snapshot failed: ${(err as Error).message}`);
    }
  };

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    log(sessionId, 'exploring', `Loaded ${page.url()}`);
    await page.waitForTimeout(800);
    await captureCurrent(url);
    resetCapture();

    for (let step = 0; step < maxSteps; step++) {
      await page.waitForTimeout(700);
      const title = (await page.title()) || page.url();
      const elements = await summarizeElements(page);
      if (!elements.length) {
        log(sessionId, 'info', 'No interactive elements found');
        break;
      }

      const plan = await planNextStep({
        goal,
        title,
        url: page.url(),
        recentUrls,
        elements,
        docs: docsContext,
      });

      if (plan.done) {
        log(sessionId, 'info', `Agent finished: ${plan.reason}`);
        break;
      }

      log(sessionId, 'exploring', `Step ${step + 1}: ${plan.reason}`);
      const before = page.url();
      const clicked = await clickByIndex(page, plan.index);
      if (!clicked) {
        log(sessionId, 'info', 'Element no longer present, retrying');
        continue;
      }

      currentSteps.push({
        id: randomUUID(),
        action: `Click ${clicked}`,
        expected: plan.workflowTitle || `Navigates from ${title}`,
      });

      try {
        await page.waitForLoadState('domcontentloaded', { timeout: 8000 });
      } catch {
        /* SPA may not fire load */
      }

      const after = page.url();
      recentUrls.push(after);
      if (after !== before) {
        sessionEdges.push({ from: before, to: after, via: clicked });
        await captureCurrent(url);
        resetCapture();
      }

      if (after !== before || currentSteps.length >= 4) {
        const wfTitle =
          plan.workflowTitle ||
          `Flow: ${title.slice(0, 40)} → ${(await page.title()).slice(0, 40)}`;
        const id = await persistWorkflow({
          projectId,
          sessionId,
          title: wfTitle,
          area: safeArea(after),
          steps: [...currentSteps],
          durationMs: Date.now() - flowStart,
        });
        workflowsFound++;
        log(sessionId, 'mapped', `Mapped workflow: ${wfTitle} (${id.slice(0, 8)})`);
        currentSteps.length = 0;
      }
    }
  } finally {
    await ctx.close().catch(() => {});
  }

  if (!tweaks.skipMapGeneration) {
    await generateAndPersistMaps(opts, sessionEdges, docsContext);
  }

  await markCompleted(
    sessionId,
    workflowsFound,
    `Session complete — ${workflowsFound} workflows, ${visitedUrls.size} pages snapshotted`,
  );
}

// ── Docs family (LLM-only) ───────────────────────────────────────────

async function runDocsMode(opts: RunOpts, tweaks: MappingTweaks) {
  const { sessionId, projectId, url, prompt } = opts;
  log(sessionId, 'info', 'Docs mode — analyzing project URL + uploaded docs (no browser)');
  if (!ENV.OPENAI_API_KEY) {
    return markFailed(sessionId, 'Docs mode requires OPENAI_API_KEY');
  }

  const docsRows = await col
    .documents()
    .find({ project_id: projectId, content: { $ne: null } }, { projection: { name: 1, content: 1 } })
    .limit(10)
    .toArray();
  const docsContext = docsRows
    .map((d) => `# ${d.name}\n${d.content}`)
    .join('\n\n')
    .slice(0, 12000);

  const sys =
    tweaks.systemPrompt ||
    'You are a QA analyst. Given a project URL and uploaded docs, infer the workflows that should exist. Output STRICT JSON: {"workflows":[{"title":"...","area":"...","steps":["...","..."]}]}';
  const userMsg = `URL: ${url}\nGOAL: ${prompt}\n\nDOCS:\n${docsContext || '(no docs uploaded)'}`;

  let workflowsFound = 0;
  try {
    const raw = await llmComplete({
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content: userMsg },
      ],
      jsonObject: true,
      maxTokens: 1500,
    });
    const parsed = JSON.parse(raw) as {
      workflows?: Array<{ title: string; area?: string; steps?: string[] }>;
    };
    for (const wf of parsed.workflows || []) {
      const steps: DiscoveredStep[] = (wf.steps || []).map((s) => ({
        id: randomUUID(),
        action: s,
        expected: wf.title,
      }));
      const id = await persistWorkflow({
        projectId,
        sessionId,
        title: wf.title,
        area: wf.area || 'inferred',
        steps,
        durationMs: 0,
      });
      workflowsFound++;
      log(sessionId, 'mapped', `Inferred workflow: ${wf.title} (${id.slice(0, 8)})`);
    }
  } catch (err) {
    if (err instanceof LlmDisabledError) {
      log(sessionId, 'error', 'OPENAI_API_KEY missing');
    } else {
      log(sessionId, 'error', `LLM error: ${(err as Error).message}`);
    }
  }

  await markCompleted(sessionId, workflowsFound, `Docs mode complete — ${workflowsFound} workflows inferred`);
}

// ── Flow family (LLM-only brainstorm) ────────────────────────────────

async function runFlowMode(opts: RunOpts, tweaks: MappingTweaks) {
  const { sessionId, projectId, url, prompt } = opts;
  log(sessionId, 'info', 'Flow mode — quick LLM-only sitemap brainstorm');
  if (!ENV.OPENAI_API_KEY) {
    return markFailed(sessionId, 'Flow mode requires OPENAI_API_KEY');
  }

  const sys = tweaks.systemPrompt || 'You output strict JSON. Be concise.';
  const userPrompt =
    tweaks.systemPrompt
      ? `URL: ${url}\nGoal: ${prompt}`
      : `Brainstorm 8-15 likely user journeys for ${url}. Goal: ${prompt}. Return JSON: {"journeys":[{"title":"...","area":"...","steps":["...","..."]}]}`;

  let workflowsFound = 0;
  try {
    const raw = await llmComplete({
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content: userPrompt },
      ],
      jsonObject: true,
      maxTokens: 1200,
    });
    const parsed = JSON.parse(raw) as {
      journeys?: Array<{ title: string; area?: string; steps?: string[] }>;
    };
    for (const j of parsed.journeys || []) {
      const steps: DiscoveredStep[] = (j.steps || []).map((s) => ({
        id: randomUUID(),
        action: s,
        expected: j.title,
      }));
      const id = await persistWorkflow({
        projectId,
        sessionId,
        title: j.title,
        area: j.area || 'brainstorm',
        steps,
        durationMs: 0,
      });
      workflowsFound++;
      log(sessionId, 'mapped', `Sketched journey: ${j.title} (${id.slice(0, 8)})`);
    }
  } catch (err) {
    log(sessionId, 'error', `LLM error: ${(err as Error).message}`);
  }

  await markCompleted(sessionId, workflowsFound, `Flow mode complete — ${workflowsFound} journeys`);
}

// ── Crawl family (no browser, no LLM) ────────────────────────────────

async function runCrawlMode(opts: RunOpts) {
  const { sessionId, projectId, url, mode } = opts;
  log(sessionId, 'info', `Crawl mode (${mode}) — fetch-based, no browser`);

  let workflowsFound = 0;
  try {
    if (mode === 'sitemap_fetch') {
      workflowsFound = await crawlSitemap(opts);
    } else if (mode === 'broken_links') {
      workflowsFound = await crawlBrokenLinks(opts);
    } else if (mode === 'header_inspect') {
      workflowsFound = await crawlHeaders(opts);
    } else if (mode === 'redirect_trace') {
      workflowsFound = await crawlRedirects(opts);
    } else if (mode === 'pdf_grab') {
      workflowsFound = await crawlPdfs(opts);
    } else if (mode === 'rss_feed_grab') {
      workflowsFound = await crawlRss(opts);
    } else {
      log(sessionId, 'error', `No crawl handler for mode ${mode}`);
    }
  } catch (err) {
    log(sessionId, 'error', `Crawl failed: ${(err as Error).message}`);
  }

  await markCompleted(sessionId, workflowsFound, `Crawl complete — ${workflowsFound} entries from ${url}`);
}

async function fetchText(target: string, init?: RequestInit, timeoutMs = 10_000): Promise<{ ok: boolean; status: number; text: string; headers: Record<string, string>; finalUrl: string }> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(target, { ...init, signal: controller.signal, redirect: 'follow' });
    const text = await res.text().catch(() => '');
    const headers: Record<string, string> = {};
    res.headers.forEach((v, k) => (headers[k] = v));
    return { ok: res.ok, status: res.status, text, headers, finalUrl: res.url };
  } finally {
    clearTimeout(t);
  }
}

async function getInternalLinksFromHome(homeUrl: string): Promise<string[]> {
  const res = await fetchText(homeUrl);
  if (!res.ok) return [];
  const origin = new URL(homeUrl).origin;
  const hrefs = new Set<string>();
  const re = /href\s*=\s*["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(res.text))) {
    try {
      const abs = new URL(m[1], homeUrl).toString();
      if (new URL(abs).origin === origin) hrefs.add(abs.split('#')[0]);
    } catch {
      /* ignore */
    }
  }
  return Array.from(hrefs).slice(0, 100);
}

async function crawlSitemap(opts: RunOpts) {
  const origin = new URL(opts.url).origin;
  const sitemapUrl = `${origin}/sitemap.xml`;
  log(opts.sessionId, 'info', `Fetching ${sitemapUrl}`);
  let count = 0;
  try {
    const sm = await fetchText(sitemapUrl);
    if (!sm.ok) {
      log(opts.sessionId, 'error', `sitemap.xml not found (HTTP ${sm.status})`);
    } else {
      const locs = Array.from(sm.text.matchAll(/<loc>([^<]+)<\/loc>/gi)).map((m) => m[1].trim());
      log(opts.sessionId, 'info', `Found ${locs.length} URLs in sitemap`);
      for (const loc of locs.slice(0, 200)) {
        await persistWorkflow({
          projectId: opts.projectId,
          sessionId: opts.sessionId,
          title: loc,
          area: 'sitemap',
          steps: [{ id: randomUUID(), action: `GET ${loc}`, expected: 'Listed in sitemap.xml' }],
          durationMs: 0,
        });
        count++;
      }
    }
  } catch (err) {
    log(opts.sessionId, 'error', `sitemap fetch failed: ${(err as Error).message}`);
  }
  // robots.txt
  try {
    const robots = await fetchText(`${origin}/robots.txt`);
    if (robots.ok && robots.text.trim()) {
      await persistWorkflow({
        projectId: opts.projectId,
        sessionId: opts.sessionId,
        title: 'robots.txt',
        area: 'sitemap',
        steps: robots.text
          .split('\n')
          .filter((l) => l.trim())
          .slice(0, 50)
          .map((line) => ({ id: randomUUID(), action: line.trim(), expected: 'directive' })),
        durationMs: 0,
      });
      count++;
      log(opts.sessionId, 'info', 'Captured robots.txt');
    }
  } catch {
    /* ignore */
  }
  return count;
}

async function crawlBrokenLinks(opts: RunOpts) {
  const links = await getInternalLinksFromHome(opts.url);
  log(opts.sessionId, 'info', `Probing ${links.length} internal links`);
  const broken: string[] = [];
  const ok: string[] = [];
  for (const link of links) {
    try {
      const r = await fetch(link, { method: 'HEAD', redirect: 'follow' });
      if (r.status >= 400) {
        broken.push(`${r.status} ${link}`);
        log(opts.sessionId, 'mapped', `BROKEN ${r.status} ${link}`);
      } else {
        ok.push(`${r.status} ${link}`);
      }
    } catch (err) {
      broken.push(`ERR ${link} — ${(err as Error).message}`);
      log(opts.sessionId, 'mapped', `ERR ${link}`);
    }
  }
  if (broken.length) {
    await persistWorkflow({
      projectId: opts.projectId,
      sessionId: opts.sessionId,
      title: `${broken.length} broken/error links`,
      area: 'broken-links',
      steps: broken.slice(0, 100).map((b) => ({ id: randomUUID(), action: b, expected: 'reachable' })),
      durationMs: 0,
    });
  }
  await persistWorkflow({
    projectId: opts.projectId,
    sessionId: opts.sessionId,
    title: `${ok.length} healthy links`,
    area: 'broken-links',
    steps: ok.slice(0, 100).map((b) => ({ id: randomUUID(), action: b, expected: 'reachable' })),
    durationMs: 0,
  });
  return broken.length + (ok.length ? 1 : 0);
}

async function crawlHeaders(opts: RunOpts) {
  const links = [opts.url, ...(await getInternalLinksFromHome(opts.url)).slice(0, 25)];
  log(opts.sessionId, 'info', `Inspecting headers on ${links.length} URLs`);
  let count = 0;
  for (const link of links) {
    try {
      const r = await fetch(link, { method: 'HEAD', redirect: 'follow' });
      const interesting = ['content-security-policy', 'strict-transport-security', 'x-frame-options', 'x-content-type-options', 'referrer-policy', 'cache-control', 'server', 'content-type'];
      const lines: string[] = [`HTTP ${r.status}`];
      for (const h of interesting) {
        const v = r.headers.get(h);
        if (v) lines.push(`${h}: ${v.slice(0, 200)}`);
      }
      await persistWorkflow({
        projectId: opts.projectId,
        sessionId: opts.sessionId,
        title: link,
        area: 'headers',
        steps: lines.map((line) => ({ id: randomUUID(), action: line, expected: 'header' })),
        durationMs: 0,
      });
      count++;
    } catch (err) {
      log(opts.sessionId, 'error', `header probe ${link}: ${(err as Error).message}`);
    }
  }
  return count;
}

async function crawlRedirects(opts: RunOpts) {
  const links = [opts.url, ...(await getInternalLinksFromHome(opts.url)).slice(0, 25)];
  log(opts.sessionId, 'info', `Tracing redirects on ${links.length} URLs`);
  let count = 0;
  for (const link of links) {
    try {
      const r = await fetch(link, { method: 'GET', redirect: 'manual' });
      const loc = r.headers.get('location');
      if (r.status >= 300 && r.status < 400 && loc) {
        await persistWorkflow({
          projectId: opts.projectId,
          sessionId: opts.sessionId,
          title: `${r.status} ${link}`,
          area: 'redirect',
          steps: [
            { id: randomUUID(), action: `Status ${r.status}`, expected: 'redirect' },
            { id: randomUUID(), action: `Location: ${loc}`, expected: 'target' },
          ],
          durationMs: 0,
        });
        count++;
      }
    } catch {
      /* ignore */
    }
  }
  return count;
}

async function crawlPdfs(opts: RunOpts) {
  const links = await getInternalLinksFromHome(opts.url);
  const pdfs = links.filter((l) => /\.(pdf|docx?|xlsx?|pptx?)(\?|$)/i.test(l));
  log(opts.sessionId, 'info', `Found ${pdfs.length} document links on the home page`);
  for (const p of pdfs) {
    try {
      const r = await fetch(p, { method: 'HEAD' });
      const cl = r.headers.get('content-length');
      const ct = r.headers.get('content-type');
      await persistWorkflow({
        projectId: opts.projectId,
        sessionId: opts.sessionId,
        title: p,
        area: 'documents',
        steps: [
          { id: randomUUID(), action: `Status ${r.status}`, expected: 'available' },
          { id: randomUUID(), action: `Type: ${ct || 'unknown'}`, expected: 'document' },
          { id: randomUUID(), action: `Size: ${cl || 'unknown'}`, expected: 'bytes' },
        ],
        durationMs: 0,
      });
    } catch (err) {
      log(opts.sessionId, 'error', `pdf head ${p}: ${(err as Error).message}`);
    }
  }
  return pdfs.length;
}

async function crawlRss(opts: RunOpts) {
  const home = await fetchText(opts.url);
  if (!home.ok) {
    log(opts.sessionId, 'error', `Could not fetch ${opts.url}`);
    return 0;
  }
  const feeds = new Set<string>();
  const re = /<link[^>]+rel\s*=\s*["']?alternate["']?[^>]+href\s*=\s*["']([^"']+)["'][^>]*type\s*=\s*["']?(application\/(?:rss|atom)\+xml)["']?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(home.text))) {
    try {
      feeds.add(new URL(m[1], opts.url).toString());
    } catch {
      /* ignore */
    }
  }
  // common defaults
  for (const path of ['/rss', '/rss.xml', '/feed', '/feed.xml', '/atom.xml']) {
    feeds.add(new URL(path, opts.url).toString());
  }
  log(opts.sessionId, 'info', `Probing ${feeds.size} candidate feed URLs`);
  let count = 0;
  for (const f of feeds) {
    try {
      const r = await fetchText(f);
      if (r.ok && /<(rss|feed)\b/i.test(r.text)) {
        const items = Array.from(r.text.matchAll(/<title>([^<]+)<\/title>/gi)).map((mm) => mm[1].trim());
        await persistWorkflow({
          projectId: opts.projectId,
          sessionId: opts.sessionId,
          title: f,
          area: 'feeds',
          steps: items.slice(0, 30).map((t) => ({ id: randomUUID(), action: t, expected: 'feed entry' })),
          durationMs: 0,
        });
        count++;
        log(opts.sessionId, 'mapped', `Feed: ${f} (${items.length} items)`);
      }
    } catch {
      /* ignore */
    }
  }
  return count;
}

// ── Map generation ───────────────────────────────────────────────────

async function generateAndPersistMaps(
  opts: RunOpts,
  edges: Array<{ from: string; to: string; via: string }>,
  docsContext: string,
) {
  const { sessionId, projectId, url } = opts;
  const project = await col.projects().findOne({ _id: projectId });
  const snapshots = await col.snapshots().find({ session_id: sessionId }).toArray();
  if (!snapshots.length) {
    log(sessionId, 'info', 'No snapshots to generate maps from');
    return;
  }
  log(sessionId, 'info', `Generating map styles from ${snapshots.length} snapshots…`);
  const maps = await generateAllMaps(
    {
      projectName: project?.name || 'project',
      projectUrl: url,
      snapshots,
      edges,
      docsContext,
    },
    !!ENV.OPENAI_API_KEY,
  );
  for (const m of maps) {
    const id = randomUUID();
    await col.maps().insertOne({
      _id: id,
      project_id: projectId,
      session_id: sessionId,
      kind: m.kind,
      title: m.title,
      description: m.description,
      generated_by: m.generatedBy,
      data: m.data,
      generated_at: Date.now(),
    });
    bus.publish(`session:${sessionId}`, 'map', { id, kind: m.kind, title: m.title });
    bus.publish(`project:${projectId}`, 'map', { id, kind: m.kind, title: m.title });
  }
  log(sessionId, 'info', `Generated ${maps.length} map styles`);
}

function safeArea(u: string): string {
  try {
    return new URL(u).pathname.split('/').filter(Boolean)[0] || 'root';
  } catch {
    return 'root';
  }
}
