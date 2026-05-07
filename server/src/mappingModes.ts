// Catalog of mapping strategies. Each mode is a different "scoop" — what raw
// material we pull off the site (HTML, CSS, images, PDFs, fonts, video, JS,
// cookies, screenshots, etc.) plus how we drive the browser to get it.

export type MappingFamily =
  | 'playwright' // headless Chromium + LLM planner
  | 'docs' // LLM-only, reads URL + uploaded documents
  | 'flow' // LLM-only quick brainstorm from URL
  | 'crawl'; // fetch-based, no browser, no LLM (HTTP probes)

export type MappingModeId =
  // originals
  | 'playwright'
  | 'docs'
  | 'flow'
  | 'hybrid'
  // capture-focused (what raw material to scoop)
  | 'html_dump'
  | 'css_extract'
  | 'js_bundles'
  | 'image_gallery'
  | 'pdf_grab'
  | 'media_grab'
  | 'font_inventory'
  | 'color_palette'
  | 'screenshot_set'
  | 'full_page_shot'
  | 'mobile_shot'
  | 'dom_tree'
  | 'computed_styles'
  | 'favicon_manifest'
  | 'meta_social'
  | 'cookie_storage'
  | 'iframe_embeds'
  | 'redirect_trace'
  | 'header_inspect'
  | 'sitemap_fetch'
  | 'broken_links'
  | 'source_map_grab'
  | 'rss_feed_grab'
  | 'download_assets';

/** Per-mode tweaks consumed by the agent runtime. All optional. */
export interface MappingTweaks {
  maxSteps?: number;
  viewport?: { width: number; height: number };
  mobile?: boolean;
  colorScheme?: 'light' | 'dark';
  recordNetwork?: boolean;
  /** Take a viewport screenshot on each page. */
  screenshot?: boolean;
  /** Take a full-page (scrolling) screenshot on each page. */
  fullPageScreenshot?: boolean;
  /** Save every <img>, background-image, or asset into the snapshot. */
  collectImages?: boolean;
  /** Fetch every <link rel="stylesheet"> body. */
  collectCss?: boolean;
  /** Fetch every <script src> body. */
  collectJs?: boolean;
  /** Capture document.cookie + localStorage + sessionStorage. */
  collectStorage?: boolean;
  /** Capture computed styles for visible elements. */
  collectComputedStyles?: boolean;
  /** Capture response headers for every request. */
  collectHeaders?: boolean;
  /** Limit captures to specific resource types (image, document, font, media, script, stylesheet). */
  resourceTypes?: string[];
  /** Save matching response bodies to disk-ish (map data). */
  downloadMatching?: string; // regex string, e.g. ".pdf$"
  goalPrefix?: string;
  systemPrompt?: string;
  skipMapGeneration?: boolean;
}

export interface MappingModeMeta {
  id: MappingModeId;
  label: string;
  description: string;
  hint: string;
  family: MappingFamily;
  usesBrowser: boolean;
  usesLlm: boolean;
  tweaks?: MappingTweaks;
}

export const MAPPING_MODES: MappingModeMeta[] = [
  // ── original four ────────────────────────────────────────────────────────
  {
    id: 'playwright',
    label: 'Playwright explore',
    description:
      'Headless Chromium driven by an LLM planner. Real clicks, real navigation, captures live workflows + a snapshot of every page visited.',
    hint: 'Best for: working web apps you can hit in a browser.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: true,
  },
  {
    id: 'docs',
    label: 'Docs analysis',
    description:
      'No browser. The LLM reads your URL and uploaded documents (PRDs, help docs, test plans) and infers expected workflows.',
    hint: 'Best for: pre-launch apps or projects with rich docs.',
    family: 'docs',
    usesBrowser: false,
    usesLlm: true,
  },
  {
    id: 'flow',
    label: 'Flow / sitemap brainstorm',
    description: 'Fast LLM-only pass that brainstorms expected user journeys from the URL alone.',
    hint: 'Best for: quick starter list of flows.',
    family: 'flow',
    usesBrowser: false,
    usesLlm: true,
  },
  {
    id: 'hybrid',
    label: 'Hybrid (docs + Playwright)',
    description:
      'Playwright explores the live app, but the planner is steered by your uploaded docs so it focuses on documented features first.',
    hint: 'Best for: apps with both a live URL and good docs.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: true,
    tweaks: { goalPrefix: 'Focus on features mentioned in the uploaded docs.' },
  },

  // ── HTML / DOM ───────────────────────────────────────────────────────────
  {
    id: 'html_dump',
    label: 'HTML dump',
    description:
      'Save the full rendered HTML of every page visited — exactly what the browser sees, after JS runs.',
    hint: 'Best for: archiving the live HTML of an app.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: true,
    tweaks: { maxSteps: 15 },
  },
  {
    id: 'dom_tree',
    label: 'DOM tree',
    description:
      'Walks the rendered DOM and saves a structural tree (tag, id, class, role, text length) for every element.',
    hint: 'Best for: structural diffing and layout analysis.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: false,
    tweaks: { maxSteps: 10 },
  },
  {
    id: 'computed_styles',
    label: 'Computed styles',
    description:
      'Captures the computed CSS (color, font, spacing, display) of every visible element on each page.',
    hint: 'Best for: design-system audits and CSS inventory.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: false,
    tweaks: { collectComputedStyles: true, maxSteps: 8 },
  },

  // ── CSS / JS / Fonts ─────────────────────────────────────────────────────
  {
    id: 'css_extract',
    label: 'CSS extract',
    description:
      'Downloads every <link rel="stylesheet"> body the site loads. Saves stylesheet URLs + raw CSS contents.',
    hint: 'Best for: design tokens, theme reverse-engineering.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: false,
    tweaks: { collectCss: true, recordNetwork: true, resourceTypes: ['stylesheet'] },
  },
  {
    id: 'js_bundles',
    label: 'JS bundles',
    description:
      'Downloads every <script src> the site loads. Useful for spotting frameworks, vendor bundles, source maps.',
    hint: 'Best for: bundle analysis and tech-stack fingerprinting.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: false,
    tweaks: { collectJs: true, recordNetwork: true, resourceTypes: ['script'] },
  },
  {
    id: 'source_map_grab',
    label: 'Source maps',
    description:
      'Sniffs the network for *.map files and saves them — original source recovery if the site shipped maps to prod.',
    hint: 'Best for: forensics on minified bundles.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: false,
    tweaks: { recordNetwork: true, downloadMatching: '\\.map(\\?|$)' },
  },
  {
    id: 'font_inventory',
    label: 'Font inventory',
    description: 'Records every web font the site loads — family, src URL, weight, file size.',
    hint: 'Best for: typography audits and licensing checks.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: false,
    tweaks: { recordNetwork: true, resourceTypes: ['font'] },
  },
  {
    id: 'color_palette',
    label: 'Color palette',
    description:
      'Scans computed styles + images and pulls the dominant color palette of the site (hex codes + frequency).',
    hint: 'Best for: brand colour extraction.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: false,
    tweaks: { collectComputedStyles: true },
  },

  // ── Images / media / docs ────────────────────────────────────────────────
  {
    id: 'image_gallery',
    label: 'Image gallery',
    description:
      'Saves every <img>, srcset entry, and CSS background-image as a downloadable asset list (URL + alt + dimensions).',
    hint: 'Best for: visual asset inventory.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: false,
    tweaks: { collectImages: true, recordNetwork: true, resourceTypes: ['image'] },
  },
  {
    id: 'pdf_grab',
    label: 'PDF grab',
    description: 'Crawls links and pulls every PDF (or .docx / .xlsx) the site exposes.',
    hint: 'Best for: harvesting downloadable documents.',
    family: 'crawl',
    usesBrowser: false,
    usesLlm: false,
    tweaks: { downloadMatching: '\\.(pdf|docx?|xlsx?|pptx?)(\\?|$)', skipMapGeneration: true },
  },
  {
    id: 'media_grab',
    label: 'Audio / video',
    description: 'Captures every <video>, <audio>, and <source> URL plus any media network responses.',
    hint: 'Best for: media inventory.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: false,
    tweaks: { recordNetwork: true, resourceTypes: ['media'] },
  },
  {
    id: 'download_assets',
    label: 'Download all assets',
    description:
      'Records every network response (HTML, CSS, JS, images, fonts, JSON, XHR) — a full mirror manifest.',
    hint: 'Best for: complete site capture.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: false,
    tweaks: { recordNetwork: true, collectHeaders: true, maxSteps: 20 },
  },

  // ── Screenshots ──────────────────────────────────────────────────────────
  {
    id: 'screenshot_set',
    label: 'Screenshot set',
    description: 'Takes a viewport PNG of every page the agent visits.',
    hint: 'Best for: visual page library.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: true,
    tweaks: { screenshot: true, maxSteps: 12 },
  },
  {
    id: 'full_page_shot',
    label: 'Full-page screenshots',
    description: 'Scrolling full-page PNG of every page (the entire scroll height, not just the viewport).',
    hint: 'Best for: above-and-below-the-fold review.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: true,
    tweaks: { fullPageScreenshot: true, maxSteps: 10 },
  },
  {
    id: 'mobile_shot',
    label: 'Mobile screenshots',
    description: 'Same as screenshot set but with a 390×844 mobile viewport and touch enabled.',
    hint: 'Best for: mobile QA gallery.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: true,
    tweaks: { mobile: true, viewport: { width: 390, height: 844 }, screenshot: true, maxSteps: 10 },
  },

  // ── Metadata / network / config ──────────────────────────────────────────
  {
    id: 'favicon_manifest',
    label: 'Favicon + manifest',
    description:
      'Pulls favicons, apple-touch icons, and the PWA web app manifest (manifest.json / .webmanifest).',
    hint: 'Best for: PWA + branding asset audit.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: false,
    tweaks: { recordNetwork: true },
  },
  {
    id: 'meta_social',
    label: 'Meta + social cards',
    description:
      'Captures <title>, <meta name="description">, OpenGraph, Twitter cards, canonical, robots, JSON-LD on every page.',
    hint: 'Best for: SEO and social-share preview QA.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: false,
    tweaks: { maxSteps: 10 },
  },
  {
    id: 'cookie_storage',
    label: 'Cookies + storage',
    description: 'Reads document.cookie, localStorage, sessionStorage on every page.',
    hint: 'Best for: privacy/tracking review.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: false,
    tweaks: { collectStorage: true, maxSteps: 8 },
  },
  {
    id: 'iframe_embeds',
    label: 'Iframes + embeds',
    description: 'Lists every iframe, embed, object, and third-party widget the site loads.',
    hint: 'Best for: third-party / vendor inventory.',
    family: 'playwright',
    usesBrowser: true,
    usesLlm: false,
    tweaks: { maxSteps: 10 },
  },
  {
    id: 'header_inspect',
    label: 'HTTP headers',
    description:
      'No browser. Sends HEAD/GET against every internal URL and saves response headers (CSP, HSTS, cache, server).',
    hint: 'Best for: security-header and caching audit.',
    family: 'crawl',
    usesBrowser: false,
    usesLlm: false,
    tweaks: { collectHeaders: true, skipMapGeneration: true },
  },
  {
    id: 'redirect_trace',
    label: 'Redirect trace',
    description: 'Follows every internal link with redirect-tracking and records the full chain.',
    hint: 'Best for: SEO redirect chains and broken canonicalization.',
    family: 'crawl',
    usesBrowser: false,
    usesLlm: false,
    tweaks: { skipMapGeneration: true },
  },
  {
    id: 'broken_links',
    label: 'Broken-link crawler',
    description:
      'No browser, no LLM. Fetches every internal link from the home page and reports HTTP status.',
    hint: 'Best for: link-rot detection.',
    family: 'crawl',
    usesBrowser: false,
    usesLlm: false,
    tweaks: { skipMapGeneration: true },
  },
  {
    id: 'sitemap_fetch',
    label: 'Sitemap.xml fetch',
    description:
      'Fetches /sitemap.xml (and /robots.txt) and turns every entry into a workflow URL.',
    hint: 'Best for: instant URL inventory.',
    family: 'crawl',
    usesBrowser: false,
    usesLlm: false,
    tweaks: { skipMapGeneration: true },
  },
  {
    id: 'rss_feed_grab',
    label: 'RSS / Atom feeds',
    description: 'Auto-discovers <link rel="alternate" type="application/rss+xml"> and fetches the feed.',
    hint: 'Best for: content syndication checks.',
    family: 'crawl',
    usesBrowser: false,
    usesLlm: false,
    tweaks: { skipMapGeneration: true },
  },
];

export const DEFAULT_MAPPING_MODE: MappingModeId = 'playwright';

export function isMappingMode(value: unknown): value is MappingModeId {
  return typeof value === 'string' && MAPPING_MODES.some((m) => m.id === value);
}

export function getMode(id: MappingModeId): MappingModeMeta {
  return MAPPING_MODES.find((m) => m.id === id) || MAPPING_MODES[0];
}
