import { ENV } from './env.js';
import { llmComplete } from './llm.js';

export interface PlanCandidate {
  index: number;
  reason: string;
  workflowTitle?: string;
  done?: boolean;
}

interface ElementSummary {
  index: number;
  tag: string;
  text: string;
  role?: string;
  href?: string;
}

const SYSTEM = `You are MrQA's autonomous mapping agent. You explore web applications by choosing one interactive element to click next.
You receive: the page title, URL, an exploration goal, recently visited URLs, and a numbered list of clickable elements.
Respond ONLY with compact JSON: {"index": <number>, "reason": "<short reason>", "workflowTitle": "<optional title for a discovered flow>", "done": <true if exploration goal looks satisfied>}
Pick elements that reveal new app surface area (navigation, primary CTAs, forms). Avoid logout, external links, and elements you've clicked before. Keep reasons under 12 words.`;

export async function planNextStep(opts: {
  goal: string;
  title: string;
  url: string;
  recentUrls: string[];
  elements: ElementSummary[];
  docs: string;
}): Promise<PlanCandidate> {
  if (!ENV.OPENAI_API_KEY) {
    return heuristicPlan(opts);
  }
  try {
    const userMsg = JSON.stringify({
      goal: opts.goal,
      page: { title: opts.title, url: opts.url },
      recentUrls: opts.recentUrls.slice(-8),
      docs: opts.docs.slice(0, 2000),
      elements: opts.elements.slice(0, 40),
    });

    const content = await llmComplete({
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: userMsg },
      ],
      temperature: 0.4,
      jsonObject: true,
      maxTokens: 200,
    });
    const parsed = JSON.parse(content) as PlanCandidate;
    if (typeof parsed.index !== 'number') return heuristicPlan(opts);
    return parsed;
  } catch (err) {
    console.warn('[planner] LLM failed, falling back:', (err as Error).message);
    return heuristicPlan(opts);
  }
}

function heuristicPlan(opts: {
  elements: ElementSummary[];
  recentUrls: string[];
}): PlanCandidate {
  const rank = (e: ElementSummary) => {
    const t = `${e.text} ${e.href ?? ''}`.toLowerCase();
    let score = 0;
    if (e.tag === 'a' || e.role === 'link') score += 4;
    if (e.tag === 'button' || e.role === 'button') score += 3;
    if (/sign up|create|new |add|start|get started/.test(t)) score += 5;
    if (/log ?out|sign ?out|delete|remove|cancel|close/.test(t)) score -= 8;
    if (e.href && /^https?:/.test(e.href) && !e.href.includes(opts.recentUrls[0] || '')) score -= 3;
    if (opts.recentUrls.some((u) => e.href && u.includes(e.href))) score -= 4;
    if (!e.text || e.text.length < 2) score -= 2;
    return score;
  };
  const sorted = [...opts.elements].sort((a, b) => rank(b) - rank(a));
  const pick = sorted[0];
  if (!pick) return { index: 0, reason: 'no candidates', done: true };
  return {
    index: pick.index,
    reason: `heuristic: ${pick.tag}${pick.text ? ' "' + pick.text.slice(0, 24) + '"' : ''}`,
    workflowTitle: pick.text ? `Explore ${pick.text.slice(0, 40)}` : undefined,
  };
}
