// S3-compatible object storage for snapshot artifacts (screenshots, asset bodies).
// Optional — if not configured, callers should fall back to inline storage.
//
// Works with AWS S3, Cloudflare R2, Backblaze B2, MinIO, Wasabi, etc.
// Set S3_ENDPOINT for non-AWS providers.

import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { ENV, STORAGE_ENABLED } from './env.js';

let client: S3Client | null = null;
function getClient(): S3Client | null {
  if (!STORAGE_ENABLED) return null;
  if (client) return client;
  client = new S3Client({
    region: ENV.S3_REGION,
    endpoint: ENV.S3_ENDPOINT || undefined,
    forcePathStyle: ENV.S3_FORCE_PATH_STYLE || !!ENV.S3_ENDPOINT,
    credentials: {
      accessKeyId: ENV.S3_ACCESS_KEY_ID,
      secretAccessKey: ENV.S3_SECRET_ACCESS_KEY,
    },
  });
  return client;
}

export interface UploadResult {
  key: string;
  url: string;
  bytes: number;
  contentType: string;
}

function publicUrlFor(key: string): string {
  if (ENV.S3_PUBLIC_BASE_URL) {
    return `${ENV.S3_PUBLIC_BASE_URL.replace(/\/+$/, '')}/${key}`;
  }
  if (ENV.S3_ENDPOINT) {
    return `${ENV.S3_ENDPOINT.replace(/\/+$/, '')}/${ENV.S3_BUCKET}/${key}`;
  }
  return `https://${ENV.S3_BUCKET}.s3.${ENV.S3_REGION}.amazonaws.com/${key}`;
}

export async function uploadBuffer(
  key: string,
  body: Buffer,
  contentType: string,
): Promise<UploadResult | null> {
  const c = getClient();
  if (!c) return null;
  try {
    await c.send(
      new PutObjectCommand({
        Bucket: ENV.S3_BUCKET,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
    return { key, url: publicUrlFor(key), bytes: body.length, contentType };
  } catch (err) {
    console.error('[storage] upload failed', key, (err as Error).message);
    return null;
  }
}

export const isStorageEnabled = () => STORAGE_ENABLED;
