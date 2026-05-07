import type { PageSnapshotDoc } from './db.js';
import { llmComplete, LlmDisabledError } from './llm.js';

export type MapKind =
  | 'sitemap'
  | 'link_graph'
  | 'form_inventory'
  | 'click_flow'
  | 'heading_outline'
  | 'image_inventory'
  | 'button_inventory'
  | 'external_links'
  | 'asset_map'
  | 'meta_summary'
  | 'word_frequency'
  | 'page_size_chart'
  | 'depth_tree'
  | 'orphan_pages'
  | 'duplicate_titles'
  | 'feature_clusters_llm'
  | 'user_journeys_llm'
  | 'qa_checklist_llm';

export interface GeneratedMap {
  kind: MapKind;
  title: string;
  description: string;
  data: unknown; // shape depends on kind
  generatedBy: 'deterministic' | 'llm';
}

interface Ctx {
  projectName: string;
  projectUrl: string;
  snapshots: PageSnapshotDoc[];
  // Sequence of click "edges" recorded during the session: from URL → to URL with click description
  edges: Array<{ from: string; to: string; via: string }>;
  docsContext: string;
}

// ── Deterministic generators ─────────────────────────────────────────

function sitemap(ctx: Ctx): GeneratedMap {
  // Build a tree by URL path segments
  type Node = { path: string; title?: string; children: Record<string, Node>; visits: number };
  const root: Node = { path: '/', children: {}, visits: 0 };
  for (const s of ctx.snapshots) {
    let url: URL;
    try {
      url = new URL(s.url);
    } catch {
      continue;
    }
    const segs = url.pathname.split('/').filter(Boolean);
    let node = root;
    node.visits++;
    for (const seg of segs) {
      node.children[seg] = node.children[seg] || { path: seg, children: {}, visits: 0 };
      node = node.children[seg];
      node.visits++;
    }
    if (!node.title) node.title = s.title;
  }
  return {
    kind: 'sitemap',
    title: 'URL sitemap',
    description: 'All visited URLs organized by path segments.',
    data: root,
    generatedBy: 'deterministic',
  };
}

function linkGraph(ctx: Ctx): GeneratedMap {
  const nodes = new Set<string>();
  const edges: Array<{ from: string; to: string }> = [];
  for (const s of ctx.snapshots) {
    nodes.add(s.url);
    for (const l of s.links) {
      if (!l.internal) continue;
      nodes.add(l.href);
      edges.push({ from: s.url, to: l.href });
    }
  }
  return {
    kind: 'link_graph',
    title: 'Internal link graph',
    description: `${nodes.size} pages, ${edges.length} internal links.`,
    data: { nodes: Array.from(nodes), edges },
    generatedBy: 'deterministic',
  };
}

function formInventory(ctx: Ctx): GeneratedMap {
  const forms: Array<{ pageUrl: string; pageTitle: string; action: string; method: string; fields: unknown[] }> = [];
  for (const s of ctx.snapshots) {
    for (const f of s.forms) {
      forms.push({ pageUrl: s.url, pageTitle: s.title, action: f.action, method: f.method, fields: f.fields });
    }
  }
  return {
    kind: 'form_inventory',
    title: 'Form inventory',
    description: `${forms.length} forms across ${ctx.snapshots.length} pages.`,
    data: forms,
    generatedBy: 'deterministic',
  };
}

function clickFlow(ctx: Ctx): GeneratedMap {
  return {
    kind: 'click_flow',
    title: 'Click-by-click flow',
    description: `${ctx.edges.length} navigations recorded during the session.`,
    data: ctx.edges,
    generatedBy: 'deterministic',
  };
}

function headingOutline(ctx: Ctx): GeneratedMap {
  const out = ctx.snapshots.map((s) => ({
    url: s.url,
    title: s.title,
    headings: s.headings,
  }));
  return {
    kind: 'heading_outline',
    title: 'Heading outline',
    description: 'H1–H6 structure for every visited page.',
    data: out,
    generatedBy: 'deterministic',
  };
}

function imageInventory(ctx: Ctx): GeneratedMap {
  const items: Array<{ pageUrl: string; src: string; alt: string }> = [];
  for (const s of ctx.snapshots) {
    for (const i of s.images) items.push({ pageUrl: s.url, src: i.src, alt: i.alt });
  }
  return {
    kind: 'image_inventory',
    title: 'Image inventory',
    description: `${items.length} images. Alt-text gaps highlighted.`,
    data: { items, missingAlt: items.filter((i) => !i.alt).length },
    generatedBy: 'deterministic',
  };
}

function buttonInventory(ctx: Ctx): GeneratedMap {
  const items: Array<{ pageUrl: string; text: string; type: string }> = [];
  for (const s of ctx.snapshots) {
    for (const b of s.buttons) items.push({ pageUrl: s.url, text: b.text, type: b.type });
  }
  return {
    kind: 'button_inventory',
    title: 'Button inventory',
    description: `${items.length} buttons / submit-style controls.`,
    data: items,
    generatedBy: 'deterministic',
  };
}

function externalLinks(ctx: Ctx): GeneratedMap {
  const ext = new Map<string, { count: number; from: Set<string> }>();
  for (const s of ctx.snapshots) {
    for (const l of s.links) {
      if (l.internal) continue;
      const cur = ext.get(l.href) || { count: 0, from: new Set<string>() };
      cur.count++;
      cur.from.add(s.url);
      ext.set(l.href, cur);
    }
  }
  const list = Array.from(ext.entries()).map(([href, v]) => ({
    href,
    count: v.count,
    fromPages: Array.from(v.from),
  }));
  return {
    kind: 'external_links',
    title: 'External links',
    description: `${list.length} unique external destinations.`,
    data: list,
    generatedBy: 'deterministic',
  };
}

function assetMap(ctx: Ctx): GeneratedMap {
  const scripts = new Set<string>();
  const styles = new Set<string>();
  const iframes = new Set<string>();
  for (const s of ctx.snapshots) {
    s.scripts.forEach((x) => scripts.add(x));
    s.stylesheets.forEach((x) => styles.add(x));
    s.iframes.forEach((x) => iframes.add(x));
  }
  return {
    kind: 'asset_map',
    title: 'Asset map',
    description: `${scripts.size} scripts, ${styles.size} stylesheets, ${iframes.size} iframes.`,
    data: { scripts: Array.from(scripts), stylesheets: Array.from(styles), iframes: Array.from(iframes) },
    generatedBy: 'deterministic',
  };
}

function metaSummary(ctx: Ctx): GeneratedMap {
  const out = ctx.snapshots.map((s) => ({ url: s.url, title: s.title, meta: s.meta }));
  return {
    kind: 'meta_summary',
    title: 'Meta-tag summary',
    description: 'OpenGraph, description, viewport and other <meta> tags per page.',
    data: out,
    generatedBy: 'deterministic',
  };
}

const STOP = new Set(
  'the,a,an,and,or,but,if,then,is,are,was,were,be,been,being,of,to,in,on,at,for,with,as,by,from,this,that,these,those,it,its,you,your,we,our,they,their,he,she,his,her,not,no,yes,so,do,does,did,have,has,had,will,can,could,should,would,may,might,about,into,over,under,more,most,less'
    .split(','),
);

function wordFrequency(ctx: Ctx): GeneratedMap {
  const counts = new Map<string, number>();
  for (const s of ctx.snapshots) {
    const words = (s.textPreview || '').toLowerCase().match(/[a-z][a-z0-9]{2,}/g) || [];
    for (const w of words) {
      if (STOP.has(w)) continue;
      counts.set(w, (counts.get(w) || 0) + 1);
    }
  }
  const top = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 100)
    .map(([word, count]) => ({ word, count }));
  return {
    kind: 'word_frequency',
    title: 'Word frequency',
    description: 'Top 100 content words across all visited pages.',
    data: top,
    generatedBy: 'deterministic',
  };
}

function pageSizeChart(ctx: Ctx): GeneratedMap {
  const rows = ctx.snapshots.map((s) => ({
    url: s.url,
    title: s.title,
    htmlBytes: s.stats.htmlBytes,
    domNodes: s.stats.domNodes,
    interactive: s.stats.interactiveCount,
  }));
  return {
    kind: 'page_size_chart',
    title: 'Page size chart',
    description: 'HTML bytes, DOM nodes, and interactive controls per page.',
    data: rows,
    generatedBy: 'deterministic',
  };
}

function depthTree(ctx: Ctx): GeneratedMap {
  const depths = new Map<string, number>();
  // BFS from project URL using recorded edges
  const start = ctx.projectUrl;
  depths.set(start, 0);
  const queue = [start];
  const adj = new Map<string, Set<string>>();
  for (const e of ctx.edges) {
    const set = adj.get(e.from) || new Set<string>();
    set.add(e.to);
    adj.set(e.from, set);
  }
  while (queue.length) {
    const u = queue.shift()!;
    const d = depths.get(u) ?? 0;
    for (const v of adj.get(u) || []) {
      if (!depths.has(v)) {
        depths.set(v, d + 1);
        queue.push(v);
      }
    }
  }
  return {
    kind: 'depth_tree',
    title: 'Click-depth tree',
    description: 'Number of clicks from the start URL to reach each page.',
    data: Array.from(depths.entries()).map(([url, depth]) => ({ url, depth })),
    generatedBy: 'deterministic',
  };
}

function orphanPages(ctx: Ctx): GeneratedMap {
  const referenced = new Set<string>();
  for (const s of ctx.snapshots) {
    for (const l of s.links) referenced.add(l.href);
  }
  const orphans = ctx.snapshots
    .filter((s) => !referenced.has(s.url))
    .map((s) => ({ url: s.url, title: s.title }));
  return {
    kind: 'orphan_pages',
    title: 'Orphan pages',
    description: 'Pages we visited that no other page links to.',
    data: orphans,
    generatedBy: 'deterministic',
  };
}

function duplicateTitles(ctx: Ctx): GeneratedMap {
  const groups = new Map<string, string[]>();
  for (const s of ctx.snapshots) {
    const arr = groups.get(s.title) || [];
    arr.push(s.url);
    groups.set(s.title, arr);
  }
  const dups = Array.from(groups.entries())
    .filter(([, urls]) => urls.length > 1)
    .map(([title, urls]) => ({ title, urls }));
  return {
    kind: 'duplicate_titles',
    title: 'Duplicate titles',
    description: 'Pages sharing the same <title>.',
    data: dups,
    generatedBy: 'deterministic',
  };
}

// ── LLM-powered generators ───────────────────────────────────────────

function snapshotsDigest(ctx: Ctx, max = 30): string {
  return ctx.snapshots
    .slice(0, max)
    .map(
      (s) =>
        `- ${s.title} (${s.url})\n  headings: ${s.headings.slice(0, 5).map((h) => h.text).join(' | ')}\n  buttons: ${s.buttons.slice(0, 6).map((b) => b.text).filter(Boolean).join(' | ')}`,
    )
    .join('\n');
}

async function featureClustersLlm(ctx: Ctx): Promise<GeneratedMap> {
  const prompt = `You are analyzing the website "${ctx.projectName}" (${ctx.projectUrl}). Below are the pages we crawled.

PAGES:
${snapshotsDigest(ctx)}

${ctx.docsContext ? `DOCS:\n${ctx.docsContext.slice(0, 1500)}\n\n` : ''}Group the pages into 3-8 feature clusters. Return STRICT JSON:
{"clusters":[{"name":"...","summary":"...","pages":["url1","url2"]}]}`;
  const raw = await llmComplete({
    messages: [
      { role: 'system', content: 'You output strict JSON only.' },
      { role: 'user', content: prompt },
    ],
    jsonObject: true,
    maxTokens: 800,
  });
  let data: unknown = {};
  try {
    data = JSON.parse(raw);
  } catch {
    data = { error: 'failed to parse LLM output', raw };
  }
  return {
    kind: 'feature_clusters_llm',
    title: 'Feature clusters (LLM)',
    description: 'Pages grouped into product features by the language model.',
    data,
    generatedBy: 'llm',
  };
}

async function userJourneysLlm(ctx: Ctx): Promise<GeneratedMap> {
  const prompt = `Site: ${ctx.projectName} (${ctx.projectUrl})

VISITED PAGES:
${snapshotsDigest(ctx)}

CLICK SEQUENCE (from→to via):
${ctx.edges.slice(0, 50).map((e) => `${e.from} → ${e.to} (${e.via})`).join('\n')}

Propose 5-12 likely user journeys (e.g. "New user signs up → onboarding → dashboard"). Return STRICT JSON:
{"journeys":[{"name":"...","persona":"...","steps":["click X on /home","fill form on /signup", ...]}]}`;
  const raw = await llmComplete({
    messages: [
      { role: 'system', content: 'You output strict JSON only.' },
      { role: 'user', content: prompt },
    ],
    jsonObject: true,
    maxTokens: 900,
  });
  let data: unknown = {};
  try {
    data = JSON.parse(raw);
  } catch {
    data = { error: 'failed to parse LLM output', raw };
  }
  return {
    kind: 'user_journeys_llm',
    title: 'User journeys (LLM)',
    description: 'Plausible end-to-end user flows synthesized from the crawl.',
    data,
    generatedBy: 'llm',
  };
}

async function qaChecklistLlm(ctx: Ctx): Promise<GeneratedMap> {
  const prompt = `Site: ${ctx.projectName} (${ctx.projectUrl})
PAGES:
${snapshotsDigest(ctx, 20)}

${ctx.docsContext ? `DOCS EXCERPT:\n${ctx.docsContext.slice(0, 1500)}\n\n` : ''}Generate a QA test checklist. Return STRICT JSON:
{"sections":[{"area":"...","tests":[{"id":"T1","description":"...","priority":"high|medium|low"}]}]}`;
  const raw = await llmComplete({
    messages: [
      { role: 'system', content: 'You output strict JSON only.' },
      { role: 'user', content: prompt },
    ],
    jsonObject: true,
    maxTokens: 1200,
  });
  let data: unknown = {};
  try {
    data = JSON.parse(raw);
  } catch {
    data = { error: 'failed to parse LLM output', raw };
  }
  return {
    kind: 'qa_checklist_llm',
    title: 'QA test checklist (LLM)',
    description: 'A prioritized testing checklist derived from pages + docs.',
    data,
    generatedBy: 'llm',
  };
}

// ── Entry point ──────────────────────────────────────────────────────

export async function generateAllMaps(ctx: Ctx, includeLlm: boolean): Promise<GeneratedMap[]> {
  const deterministic: GeneratedMap[] = [
    sitemap(ctx),
    linkGraph(ctx),
    formInventory(ctx),
    clickFlow(ctx),
    headingOutline(ctx),
    imageInventory(ctx),
    buttonInventory(ctx),
    externalLinks(ctx),
    assetMap(ctx),
    metaSummary(ctx),
    wordFrequency(ctx),
    pageSizeChart(ctx),
    depthTree(ctx),
    orphanPages(ctx),
    duplicateTitles(ctx),
  ];
  if (!includeLlm) return deterministic;

  const llmMaps: GeneratedMap[] = [];
  for (const fn of [featureClustersLlm, userJourneysLlm, qaChecklistLlm]) {
    try {
      llmMaps.push(await fn(ctx));
    } catch (err) {
      if (err instanceof LlmDisabledError) break;
      console.warn('[maps] LLM generator failed:', (err as Error).message);
    }
  }
  return [...deterministic, ...llmMaps];
}
