import express from 'express';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import { ENV } from './env.js';
import { connectDb } from './db.js';
import { api } from './routes.js';
import { bus } from './bus.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

app.get('/health', (_req, res) => res.json({ ok: true, ts: Date.now() }));

// Token-via-query SSE routes (EventSource cannot set headers).
// Mounted before the JWT middleware in routes.ts.
function tokenFromQuery(req: express.Request, res: express.Response, next: express.NextFunction) {
  const token = (req.query.token as string) || '';
  if (!token) return next();
  try {
    const decoded = jwt.verify(token, ENV.JWT_SECRET) as { id: string };
    (req as express.Request & { userId?: string }).userId = decoded.id;
    next();
  } catch {
    res.status(401).end();
  }
}

function sseHandler(channel: string) {
  return (req: express.Request, res: express.Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: hello\ndata: ${JSON.stringify({ channel })}\n\n`);
    const ping = setInterval(() => res.write(': ping\n\n'), 20_000);
    const off = bus.subscribe(channel, ({ event, data }) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    });
    req.on('close', () => {
      clearInterval(ping);
      off();
      res.end();
    });
  };
}

app.get('/api/stream/session/:id', tokenFromQuery, (req, res) =>
  sseHandler(`session:${req.params.id}`)(req, res),
);
app.get('/api/stream/project/:id', tokenFromQuery, (req, res) =>
  sseHandler(`project:${req.params.id}`)(req, res),
);

app.use('/api', api);

connectDb()
  .then(() => {
    app.listen(ENV.PORT, () => {
      console.log(`[mrqa-server] listening on http://localhost:${ENV.PORT}`);
      console.log('[mrqa-server] storage: local JSON files in ./database');
      if (!ENV.OPENAI_API_KEY) {
        console.log('[mrqa-server] OPENAI_API_KEY not set — agent will use heuristic planner');
      }
    });
  })
  .catch((err) => {
    console.error('[mrqa-server] failed to initialize local database:', err.message);
    process.exit(1);
  });
