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
  type?: string;
}

const SYSTEM = `You are MrQA's fast autonomous QA agent. Your job is not to casually browse. Your job is to diagnose the user's QA goal quickly by choosing the next useful page interaction.
You receive: the page title, URL, a QA goal or bug report, recently visited URLs, operator hints, project docs, and numbered interactive elements.
Respond ONLY with compact JSON: {"index": <number>, "reason": "<short QA reason>", "workflowTitle": "<optional concise issue/flow title>", "done": <true if enough evidence has been gathered or the page cannot advance>}
Choose actions that help prove or disprove the reported issue: relevant navigation, primary CTAs, form fields, search, save/delete flows, account gates, checkout, settings, upload, filters, or anything tied to the user's report.
Avoid logout, destructive final confirmation, external marketing links, and repeated dead ends unless the user's QA goal requires them.
If the current page already gives enough evidence, set done true and explain why. Keep reasons under 18 words.`;

export async function planNextStep(opts: {
  goal: string;
  title: string;
  url: string;
  recentUrls: string[];
  elements: ElementSummary[];
  docs: string;
  hints?: string[];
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
      // Live human steering — strongly bias the next pick toward these.
      operatorHints: (opts.hints || []).slice(-5),
      elements: opts.elements.slice(0, 80),
    });

    const content = await llmComplete({
      messages: [
        { role: 'system', content: SYSTEM },
        ...((opts.hints && opts.hints.length)
          ? [{ role: 'system' as const, content: `URGENT operator hints (override prior reasoning):\n- ${opts.hints.join('\n- ')}` }]
          : []),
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
