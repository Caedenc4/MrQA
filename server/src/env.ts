import path from 'node:path';
import fs from 'node:fs';
function loadEnv(file: string) {
  if (!fs.existsSync(file)) return;
  const raw = fs.readFileSync(file, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined || key === 'OPENAI_API_KEY' || key === 'OPENAI_MODEL') {
      process.env[key] = val;
    }
  }
}

loadEnv(path.resolve(process.cwd(), '.env'));

// Railway sets PORT automatically; fall back to 4000 locally.
// Railway also injects RAILWAY_PUBLIC_DOMAIN — we surface it for CORS / link building.
export const ENV = {
  PORT: parseInt(process.env.PORT || '4000', 10),
  NODE_ENV: process.env.NODE_ENV || 'development',
  PUBLIC_URL:
    process.env.PUBLIC_URL ||
    (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : ''),
  CORS_ORIGIN: process.env.CORS_ORIGIN || '*',

  JWT_SECRET: process.env.JWT_SECRET || 'dev-secret-change-me',

  // OpenAI / model
  OPENAI_API_KEY: process.env.OPENAI_API_KEY || '',
  OPENAI_MODEL: process.env.OPENAI_MODEL || 'gpt-4o-mini',

  // Playwright runtime
  // Hosted environments (Railway / containers) have no display, so headed mode
  // is silently coerced to headless unless ALLOW_HEADED=1 (e.g. local dev with xvfb).
  ALLOW_HEADED: process.env.ALLOW_HEADED === '1',

  // S3-compatible object storage for snapshots / screenshots / asset bodies.
  // If S3_BUCKET is empty, the agent stores bytes inline (legacy behaviour).
  S3_BUCKET: process.env.S3_BUCKET || '',
  S3_REGION: process.env.S3_REGION || 'us-east-1',
  S3_ENDPOINT: process.env.S3_ENDPOINT || '', // optional, for R2 / MinIO / Wasabi
  S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID || '',
  S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY || '',
  S3_PUBLIC_BASE_URL: process.env.S3_PUBLIC_BASE_URL || '', // CDN / public bucket URL prefix
  S3_FORCE_PATH_STYLE: process.env.S3_FORCE_PATH_STYLE === '1',
};

export const STORAGE_ENABLED =
  !!ENV.S3_BUCKET && !!ENV.S3_ACCESS_KEY_ID && !!ENV.S3_SECRET_ACCESS_KEY;
