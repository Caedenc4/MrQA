import { ENV } from './env.js';

export interface ChatTurn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmOpts {
  messages: ChatTurn[];
  temperature?: number;
  jsonObject?: boolean;
  maxTokens?: number;
}

export class LlmDisabledError extends Error {
  constructor() {
    super('OPENAI_API_KEY not configured');
  }
}

export async function llmComplete(opts: LlmOpts): Promise<string> {
  if (!ENV.OPENAI_API_KEY) throw new LlmDisabledError();
  // GPT-5 family uses max_completion_tokens and only supports default temperature.
  const isGpt5 = /^gpt-5/i.test(ENV.OPENAI_MODEL);
  const tokenField = isGpt5 ? 'max_completion_tokens' : 'max_tokens';
  const body: Record<string, unknown> = {
    model: ENV.OPENAI_MODEL,
    messages: opts.messages,
    [tokenField]: opts.maxTokens ?? 600,
  };
  if (!isGpt5) body.temperature = opts.temperature ?? 0.5;
  if (opts.jsonObject) body.response_format = { type: 'json_object' };

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${ENV.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`OpenAI ${res.status}: ${txt.slice(0, 200)}`);
  }
  const json = (await res.json()) as { choices: { message: { content: string } }[] };
  return json.choices[0]?.message?.content ?? '';
}
