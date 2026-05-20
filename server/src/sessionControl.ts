// In-memory registry tracking the lifecycle of running agent sessions so the
// API can pause / resume / stop them. State lives only in this process — if
// the server restarts, all in-flight sessions are forgotten.

export type SessionState = 'running' | 'paused' | 'stopping' | 'stopped';

interface Entry {
  state: SessionState;
  abort: AbortController;
  // resolved each time the state leaves 'paused', so the agent loop can await it.
  unpauseWaiters: Array<() => void>;
  // Pending steer hints injected via the API. The agent drains these between steps.
  hints: string[];
}

const entries = new Map<string, Entry>();

export function registerSession(sessionId: string): AbortSignal {
  const abort = new AbortController();
  entries.set(sessionId, { state: 'running', abort, unpauseWaiters: [], hints: [] });
  return abort.signal;
}

export function unregisterSession(sessionId: string): void {
  entries.delete(sessionId);
}

export function getState(sessionId: string): SessionState | null {
  return entries.get(sessionId)?.state ?? null;
}

export function pauseSession(sessionId: string): boolean {
  const e = entries.get(sessionId);
  if (!e || e.state !== 'running') return false;
  e.state = 'paused';
  return true;
}

export function resumeSession(sessionId: string): boolean {
  const e = entries.get(sessionId);
  if (!e || e.state !== 'paused') return false;
  e.state = 'running';
  for (const w of e.unpauseWaiters.splice(0)) w();
  return true;
}

export function stopSession(sessionId: string): boolean {
  const e = entries.get(sessionId);
  if (!e) return false;
  e.state = 'stopping';
  e.abort.abort();
  // also release any pause waiters so the loop can fall through and exit
  for (const w of e.unpauseWaiters.splice(0)) w();
  return true;
}

/** Await this between agent steps. Resolves immediately when running, blocks
 *  while paused, and throws when stopped so the caller can clean up. */
export async function checkpoint(sessionId: string): Promise<void> {
  const e = entries.get(sessionId);
  if (!e) return; // session was unregistered — let it finish naturally
  if (e.state === 'stopping' || e.state === 'stopped') {
    throw new SessionStoppedError();
  }
  if (e.state === 'paused') {
    await new Promise<void>((resolve) => e.unpauseWaiters.push(resolve));
    const resumedState = entries.get(sessionId)?.state;
    if (resumedState === 'stopping' || resumedState === 'stopped') {
      throw new SessionStoppedError();
    }
  }
}

export class SessionStoppedError extends Error {
  constructor() {
    super('session stopped');
    this.name = 'SessionStoppedError';
  }
}

/** Push a steer hint onto the queue. Returns false if the session isn't live. */
export function pushHint(sessionId: string, hint: string): boolean {
  const e = entries.get(sessionId);
  if (!e) return false;
  e.hints.push(hint);
  return true;
}

/** Pop all queued hints (called by the agent before each planning call). */
export function drainHints(sessionId: string): string[] {
  const e = entries.get(sessionId);
  if (!e || e.hints.length === 0) return [];
  return e.hints.splice(0);
}
