import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { getEnv } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { logger } from '@/lib/logger';

/**
 * Verifies a webhook (or callback) request from Recall.ai, exactly as documented in
 * https://docs.recall.ai/docs/authenticating-requests-from-recallai :
 *
 * - headers `webhook-id`, `webhook-timestamp`, `webhook-signature` (workspace secret), or the legacy
 *   `svix-id`, `svix-timestamp`, `svix-signature` (per-endpoint Svix secret);
 * - secret format `whsec_<base64 key>`; HMAC-SHA256 over `${id}.${timestamp}.${rawBody}`, base64 encoded;
 * - the signature header holds space-separated `v1,<base64>` entries (others ignored); any match is accepted
 *   (several are present during secret rotation), compared in constant time.
 *
 * We additionally reject timestamps outside ±`toleranceSec` (replay protection).
 */
export interface VerifyRecallWebhookInput {
  headers: Headers | Record<string, string | string[] | undefined>;
  /** The raw request body exactly as received (never re-serialised JSON). Empty string for GET. */
  rawBody: string;
  /** Defaults to env RECALL_WEBHOOK_SECRET (comma separated). */
  secrets?: readonly string[];
  now?: Date;
  toleranceSec?: number;
}

export interface VerifiedRecallWebhook {
  /** The message id — use it as the idempotency key. */
  id: string;
  timestamp: number;
}

const invalid = (reason: string) => {
  logger.warn({ provider: 'recall', reason }, 'recall webhook rejected');
  return new AppError('UNAUTHENTICATED', { message: 'Invalid webhook signature', retryable: false });
};

function headerGetter(headers: VerifyRecallWebhookInput['headers']): (name: string) => string | null {
  if (headers instanceof Headers) return (name) => headers.get(name);
  const lower = new Map<string, string>();
  for (const [k, v] of Object.entries(headers)) {
    if (v === undefined) continue;
    lower.set(k.toLowerCase(), Array.isArray(v) ? v.join(',') : v);
  }
  return (name) => lower.get(name) ?? null;
}

function decodeSecret(secret: string): Buffer | null {
  if (!secret.startsWith('whsec_')) return null;
  const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
  return key.length > 0 ? key : null;
}

export function signRecallPayload(
  secret: string,
  id: string,
  timestamp: number | string,
  rawBody: string,
): string {
  const key = decodeSecret(secret);
  if (!key) throw new RangeError('Recall webhook secrets must start with "whsec_"');
  return createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`).digest('base64');
}

/**
 * Builds the headers Recall would send for `rawBody` (for local testing and the fake provider).
 * Returns `webhook-*` headers.
 */
export function signRecallWebhook({
  secret,
  rawBody,
  id = `msg_${Date.now().toString(36)}`,
  timestamp = Math.floor(Date.now() / 1000),
}: {
  secret: string;
  rawBody: string;
  id?: string;
  timestamp?: number;
}): Record<string, string> {
  return {
    'webhook-id': id,
    'webhook-timestamp': String(timestamp),
    'webhook-signature': `v1,${signRecallPayload(secret, id, timestamp, rawBody)}`,
  };
}

export function verifyRecallWebhook({
  headers,
  rawBody,
  secrets,
  now = new Date(),
  toleranceSec = 300,
}: VerifyRecallWebhookInput): VerifiedRecallWebhook {
  const configured = secrets ?? getEnv().recall.webhookSecrets;
  const keys = configured.map(decodeSecret).filter((k): k is Buffer => k !== null);
  if (keys.length === 0) throw invalid('no valid webhook secret configured');

  const get = headerGetter(headers);
  const family = get('webhook-id') !== null ? 'webhook' : 'svix';
  const id = get(`${family}-id`);
  const timestampRaw = get(`${family}-timestamp`);
  const signatureHeader = get(`${family}-signature`);
  if (!id || !timestampRaw || !signatureHeader) throw invalid('missing signature headers');

  if (!/^\d{1,12}$/.test(timestampRaw.trim())) throw invalid('malformed timestamp');
  const timestamp = Number(timestampRaw.trim());
  const nowSec = Math.floor(now.getTime() / 1000);
  if (Math.abs(nowSec - timestamp) > toleranceSec) throw invalid('timestamp outside tolerance');

  const signedContent = `${id}.${timestampRaw.trim()}.${rawBody}`;
  const expected = keys.map((key) => createHmac('sha256', key).update(signedContent).digest());

  for (const entry of signatureHeader.split(' ')) {
    const comma = entry.indexOf(',');
    if (comma < 0) continue;
    const version = entry.slice(0, comma);
    if (version !== 'v1') continue;
    const given = Buffer.from(entry.slice(comma + 1), 'base64');
    for (const exp of expected) {
      if (given.length === exp.length && timingSafeEqual(new Uint8Array(given), new Uint8Array(exp))) {
        return { id, timestamp };
      }
    }
  }
  throw invalid('no matching signature');
}
