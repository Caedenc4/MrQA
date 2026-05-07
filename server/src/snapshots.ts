import type { BrowserContext, Page } from 'playwright';

export interface SnapshotExtras {
  /** PNG screenshot, base64 (no data: prefix). */
  screenshot?: string;
  /** Full-page (scrolling) PNG screenshot, base64. */
  fullPageScreenshot?: string;
  /** Cookies for the page origin. */
  cookies?: Array<{ name: string; value: string; domain: string; path: string }>;
  /** localStorage key/values. */
  localStorage?: Record<string, string>;
  /** sessionStorage key/values. */
  sessionStorage?: Record<string, string>;
  /** Computed styles sample (one entry per visible element type). */
  computedStyles?: Array<{
    selector: string;
    color: string;
    backgroundColor: string;
    fontFamily: string;
    fontSize: string;
    display: string;
  }>;
  /** Dominant colors extracted from computed styles (hex). */
  palette?: Array<{ color: string; count: number }>;
  /** Network log captured while this page was loading. */
  network?: Array<{
    url: string;
    method: string;
    status?: number;
    resourceType: string;
    sizeBytes?: number;
    headers?: Record<string, string>;
  }>;
  /** Stylesheet bodies fetched while this page was loading. */
  cssBodies?: Array<{ url: string; body: string; bytes: number }>;
  /** Script bodies fetched while this page was loading. */
  jsBodies?: Array<{ url: string; body: string; bytes: number }>;
  /** PWA manifest (parsed JSON). */
  manifest?: unknown;
  /** Saved file URLs that matched the downloadMatching regex. */
  downloads?: Array<{ url: string; bytes: number; contentType?: string }>;
}

export interface PageSnapshot {
  url: string;
  title: string;
  capturedAt: number;
  html: string; // full outerHTML, truncated to MAX_HTML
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
  extras?: SnapshotExtras;
}

const MAX_HTML = 250_000;
const MAX_TEXT_PREVIEW = 4_000;

/**
 * Run inside the browser to extract every interesting bit of the page.
 * Returns a structured snapshot — caller stores it per-page in Mongo.
 */
export async function capturePageSnapshot(page: Page, hostUrl: string): Promise<PageSnapshot> {
  const raw = await page.evaluate((host: string) => {
    const hostOrigin = (() => {
      try {
        return new URL(host).origin;
      } catch {
        return '';
      }
    })();
    const isInternal = (u: string) => {
      try {
        return new URL(u, location.href).origin === hostOrigin;
      } catch {
        return false;
      }
    };

    const links = Array.from(document.querySelectorAll('a[href]')).map((a) => {
      const el = a as HTMLAnchorElement;
      return { href: el.href, text: (el.innerText || '').trim().slice(0, 120), internal: isInternal(el.href) };
    });

    const forms = Array.from(document.querySelectorAll('form')).map((f) => {
      const fields = Array.from(f.querySelectorAll('input, textarea, select')).map((el) => {
        const e = el as HTMLInputElement;
        return {
          name: e.name || e.id || '',
          type: e.type || el.tagName.toLowerCase(),
          required: !!e.required,
          placeholder: e.placeholder || undefined,
        };
      });
      return { action: f.action || location.href, method: (f.method || 'get').toUpperCase(), fields };
    });

    const buttons = Array.from(document.querySelectorAll('button, [role="button"], input[type="submit"]')).map((b) => {
      const el = b as HTMLButtonElement;
      return {
        text: (el.innerText || el.value || '').trim().slice(0, 120),
        type: el.type || 'button',
        ariaLabel: el.getAttribute('aria-label') || undefined,
      };
    });

    const headings: Array<{ level: number; text: string }> = [];
    for (let i = 1; i <= 6; i++) {
      Array.from(document.querySelectorAll(`h${i}`)).forEach((h) => {
        const t = (h as HTMLElement).innerText.trim();
        if (t) headings.push({ level: i, text: t.slice(0, 200) });
      });
    }

    const images = Array.from(document.querySelectorAll('img')).slice(0, 200).map((img) => {
      const e = img as HTMLImageElement;
      return { src: e.src, alt: e.alt || '', width: e.naturalWidth || undefined, height: e.naturalHeight || undefined };
    });

    const meta: Record<string, string> = {};
    Array.from(document.querySelectorAll('meta')).forEach((m) => {
      const el = m as HTMLMetaElement;
      const key = el.getAttribute('name') || el.getAttribute('property') || '';
      const val = el.getAttribute('content') || '';
      if (key && val) meta[key] = val.slice(0, 500);
    });

    const scripts = Array.from(document.querySelectorAll('script[src]'))
      .map((s) => (s as HTMLScriptElement).src)
      .filter(Boolean)
      .slice(0, 100);

    const stylesheets = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
      .map((l) => (l as HTMLLinkElement).href)
      .filter(Boolean)
      .slice(0, 100);

    const inputs = Array.from(document.querySelectorAll('input, textarea, select'))
      .slice(0, 200)
      .map((el) => {
        const e = el as HTMLInputElement;
        return { name: e.name || e.id || '', type: e.type || el.tagName.toLowerCase(), placeholder: e.placeholder || undefined };
      });

    const iframes = Array.from(document.querySelectorAll('iframe'))
      .map((f) => (f as HTMLIFrameElement).src)
      .filter(Boolean)
      .slice(0, 50);

    const html = document.documentElement.outerHTML;
    const visibleText = document.body?.innerText || '';

    const interactiveCount =
      document.querySelectorAll('a[href], button, [role="button"], input, textarea, select').length;

    return {
      title: document.title,
      url: location.href,
      html,
      visibleText,
      links,
      forms,
      buttons,
      headings,
      images,
      meta,
      scripts,
      stylesheets,
      inputs,
      iframes,
      domNodes: document.getElementsByTagName('*').length,
      interactiveCount,
    };
  }, hostUrl);

  const html = raw.html.slice(0, MAX_HTML);
  return {
    url: raw.url,
    title: raw.title,
    capturedAt: Date.now(),
    html,
    textPreview: raw.visibleText.slice(0, MAX_TEXT_PREVIEW),
    links: raw.links,
    forms: raw.forms,
    buttons: raw.buttons,
    headings: raw.headings,
    images: raw.images,
    meta: raw.meta,
    scripts: raw.scripts,
    stylesheets: raw.stylesheets,
    inputs: raw.inputs,
    iframes: raw.iframes,
    stats: {
      domNodes: raw.domNodes,
      interactiveCount: raw.interactiveCount,
      htmlBytes: html.length,
      visibleTextLength: raw.visibleText.length,
    },
  };
}

const MAX_SHOT_BYTES = 600_000; // ~600KB cap per screenshot when stored in Mongo
const MAX_BODY_BYTES = 200_000; // per CSS/JS body

/** Take a viewport screenshot and return base64 (or undefined if too large). */
export async function captureScreenshot(page: Page, fullPage = false): Promise<string | undefined> {
  try {
    const buf = await page.screenshot({ fullPage, type: 'png' });
    if (buf.length > MAX_SHOT_BYTES) return undefined;
    return buf.toString('base64');
  } catch {
    return undefined;
  }
}

/** Pull cookies, localStorage, sessionStorage. */
export async function captureStorage(
  page: Page,
  ctx: BrowserContext,
): Promise<Pick<SnapshotExtras, 'cookies' | 'localStorage' | 'sessionStorage'>> {
  const out: Pick<SnapshotExtras, 'cookies' | 'localStorage' | 'sessionStorage'> = {};
  try {
    const cookies = await ctx.cookies(page.url());
    out.cookies = cookies.map((c) => ({ name: c.name, value: c.value.slice(0, 200), domain: c.domain, path: c.path }));
  } catch {
    /* ignore */
  }
  try {
    const storage = await page.evaluate(() => {
      const ls: Record<string, string> = {};
      const ss: Record<string, string> = {};
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i)!;
          ls[k] = (localStorage.getItem(k) || '').slice(0, 500);
        }
      } catch {
        /* blocked */
      }
      try {
        for (let i = 0; i < sessionStorage.length; i++) {
          const k = sessionStorage.key(i)!;
          ss[k] = (sessionStorage.getItem(k) || '').slice(0, 500);
        }
      } catch {
        /* blocked */
      }
      return { ls, ss };
    });
    out.localStorage = storage.ls;
    out.sessionStorage = storage.ss;
  } catch {
    /* ignore */
  }
  return out;
}

/** Sample of computed styles + dominant color palette. */
export async function captureComputedStyles(
  page: Page,
): Promise<Pick<SnapshotExtras, 'computedStyles' | 'palette'>> {
  try {
    const data = await page.evaluate(() => {
      const SAMPLE_TAGS = ['body', 'h1', 'h2', 'h3', 'p', 'a', 'button', 'nav', 'header', 'footer', 'main', 'input'];
      const styles: Array<{ selector: string; color: string; backgroundColor: string; fontFamily: string; fontSize: string; display: string }> = [];
      for (const tag of SAMPLE_TAGS) {
        const el = document.querySelector(tag) as HTMLElement | null;
        if (!el) continue;
        const cs = window.getComputedStyle(el);
        styles.push({
          selector: tag,
          color: cs.color,
          backgroundColor: cs.backgroundColor,
          fontFamily: cs.fontFamily.slice(0, 100),
          fontSize: cs.fontSize,
          display: cs.display,
        });
      }
      // sample 200 visible elements for color frequency
      const all = Array.from(document.querySelectorAll<HTMLElement>('body *')).slice(0, 200);
      const counts = new Map<string, number>();
      const bump = (c: string) => {
        if (!c || c === 'rgba(0, 0, 0, 0)' || c === 'transparent') return;
        counts.set(c, (counts.get(c) || 0) + 1);
      };
      for (const el of all) {
        const cs = window.getComputedStyle(el);
        bump(cs.color);
        bump(cs.backgroundColor);
        bump(cs.borderColor);
      }
      const palette = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20)
        .map(([color, count]) => ({ color, count }));
      return { styles, palette };
    });
    return { computedStyles: data.styles, palette: data.palette };
  } catch {
    return {};
  }
}

/** Try to fetch /manifest.webmanifest or /manifest.json. */
export async function captureManifest(page: Page, hostUrl: string): Promise<unknown | undefined> {
  try {
    const href = await page.evaluate(() => {
      const link = document.querySelector('link[rel~="manifest"]') as HTMLLinkElement | null;
      return link ? link.href : null;
    });
    const candidate = href || new URL('/manifest.json', hostUrl).toString();
    const res = await fetch(candidate);
    if (!res.ok) return undefined;
    const text = await res.text();
    if (text.length > 100_000) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      return text.slice(0, 5000);
    }
  } catch {
    return undefined;
  }
}

/** Bounded helper to read a response body to text. */
export async function safeReadBody(
  bodyPromise: Promise<Buffer>,
): Promise<{ body: string; bytes: number } | undefined> {
  try {
    const buf = await bodyPromise;
    if (buf.length > MAX_BODY_BYTES) return { body: buf.toString('utf8').slice(0, MAX_BODY_BYTES), bytes: buf.length };
    return { body: buf.toString('utf8'), bytes: buf.length };
  } catch {
    return undefined;
  }
}
