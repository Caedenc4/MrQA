// Mock agent that simulates streaming exploration progress.
import type { Workflow, Platform, Role } from './types';

const AREAS = ['Auth', 'Onboarding', 'Dashboard', 'Settings', 'Billing', 'Team', 'Notifications', 'Search', 'Data', 'Admin'];
const VERBS = ['Create', 'Edit', 'Delete', 'Share', 'Export', 'Filter', 'Reorder', 'Duplicate', 'Archive', 'Restore'];
const NOUNS = ['project', 'workspace', 'item', 'invoice', 'comment', 'tag', 'webhook', 'API key', 'role', 'integration'];

const PLATFORM_SETS: Platform[][] = [
  ['web'],
  ['web', 'ios'],
  ['ios', 'android'],
  ['web', 'ios', 'android'],
];
const ROLE_SETS: Role[][] = [['member'], ['admin'], ['admin', 'member'], ['owner'], ['member', 'guest']];

let counter = 1000;
const id = () => `gen-${counter++}`;

function randItem<T>(arr: T[]): T { return arr[Math.floor(Math.random() * arr.length)]; }

export function generateWorkflow(): Workflow {
  const verb = randItem(VERBS);
  const noun = randItem(NOUNS);
  const area = randItem(AREAS);
  return {
    id: id(),
    title: `${verb} ${noun}`,
    area,
    status: 'mapped',
    platforms: randItem(PLATFORM_SETS),
    roles: randItem(ROLE_SETS),
    steps: [
      { id: 's1', action: `Navigate to ${area} area` },
      { id: 's2', action: `Trigger "${verb} ${noun}" action` },
      { id: 's3', action: 'Fill required fields' },
      { id: 's4', action: 'Submit and verify confirmation' },
    ],
    lastRun: 'just now',
    durationMs: 800 + Math.floor(Math.random() * 6000),
    discoveredAt: Date.now(),
  };
}

export type LogKind = 'discovered' | 'exploring' | 'mapped' | 'switching' | 'info';

export interface AgentEvent {
  kind: LogKind;
  text: string;
  workflow?: Workflow;
}

/** Streams a sequence of agent events to the callback. Returns a cancel fn. */
export function runAgentSession(
  prompt: string,
  onEvent: (e: AgentEvent) => void,
  onDone: (workflowsFound: number) => void,
): () => void {
  let cancelled = false;
  let found = 0;

  const events: (() => void)[] = [
    () => onEvent({ kind: 'info', text: `Received prompt: "${prompt.slice(0, 80)}"` }),
    () => onEvent({ kind: 'info', text: 'Spinning up 12 parallel sessions across web, iOS, and Android…' }),
    () => onEvent({ kind: 'info', text: 'Loaded context: 4 documents indexed.' }),
    () => onEvent({ kind: 'switching', text: 'role: guest → member' }),
  ];

  // 8 discovery cycles
  for (let i = 0; i < 8; i++) {
    events.push(() => {
      const w = generateWorkflow();
      found++;
      onEvent({ kind: 'discovered', text: `${w.area} → ${w.title}`, workflow: w });
    });
    if (i % 3 === 1) {
      events.push(() => onEvent({ kind: 'switching', text: `device: ${randItem(['web → iOS', 'iOS → Android', 'web → Android'])}` }));
    }
    if (i % 4 === 2) {
      events.push(() => onEvent({ kind: 'exploring', text: `Probing dynamic state in ${randItem(AREAS)}…` }));
    }
  }

  events.push(() => onEvent({ kind: 'info', text: `Verifying ${found} workflows across configured platforms…` }));
  events.push(() => onEvent({ kind: 'mapped', text: `${found} workflows ready for review.` }));

  let i = 0;
  const tick = () => {
    if (cancelled) return;
    if (i >= events.length) {
      onDone(found);
      return;
    }
    events[i++]();
    setTimeout(tick, 350 + Math.random() * 600);
  };
  setTimeout(tick, 200);

  return () => { cancelled = true; };
}

/** Simulates a streaming chat reply, calling onChunk with growing text. */
export function streamAgentReply(prompt: string, onChunk: (text: string) => void, onDone: () => void): () => void {
  let cancelled = false;
  const reply = craftReply(prompt);
  const tokens = reply.split(/(\s+)/);
  let acc = '';
  let i = 0;
  const tick = () => {
    if (cancelled) return;
    if (i >= tokens.length) {
      onDone();
      return;
    }
    acc += tokens[i++];
    onChunk(acc);
    setTimeout(tick, 18 + Math.random() * 40);
  };
  setTimeout(tick, 250);
  return () => { cancelled = true; };
}

function craftReply(prompt: string): string {
  const p = prompt.toLowerCase();
  if (p.includes('map') || p.includes('explore')) {
    return "On it. I'll spin up parallel sessions across the configured platforms and start exploring. As I discover new workflows I'll add them to your map and notify you here. Want me to focus on any specific area first, or go end-to-end?";
  }
  if (p.includes('billing') || p.includes('checkout')) {
    return "I'll concentrate on billing and checkout flows — including subscription, plan changes, payment methods, discount codes, and cancellation paths. I'll re-test SAVE20 since it's currently flagged as broken.";
  }
  if (p.includes('broken') || p.includes('fail')) {
    return "Reviewing the failure. The discount code flow returns a 500 from /api/checkout/discount when SAVE20 is applied. The frontend swallows the error, so the UI silently keeps the original total. I can open a draft bug report with steps to reproduce.";
  }
  if (p.includes('coverage') || p.includes('gap')) {
    return "Current coverage spans 8 areas with 20 mapped workflows. The biggest gaps I see: deleted-account recovery, expired-trial flows, and mobile push deep-links beyond iOS. Want me to prioritize any of these?";
  }
  if (p.includes('hi') || p.includes('hello') || p.length < 12) {
    return "Hey — I'm your Mapping Agent. Tell me what to explore (or just say \"map my app\") and I'll get to work.";
  }
  return "Got it. I'll explore that and update you as I learn more about how it fits into the existing workflow map.";
}
