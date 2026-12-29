import 'server-only';
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { getEnv } from '@/lib/env';

/**
 * Small helpers for secrets we store or hand out. Keys are derived from BETTER_AUTH_SECRET per purpose, so changing
 * that secret makes stored tokens unreadable (people connect their Google Drive again).
 */
function keyFor(purpose: string): Buffer {
  return Buffer.from(hkdfSync('sha256', getEnv().auth.secret, 'debrief', purpose, 32));
}

/** AES-256-GCM, as `v1.<iv>.<tag>.<data>` (base64url). */
export function encryptSecret(plain: string, purpose: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFor(purpose), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

/** The plain text, or null when it was tampered with or encrypted with another key. */
export function decryptSecret(value: string, purpose: string): string | null {
  const [version, iv, tag, data] = value.split('.');
  if (version !== 'v1' || !iv || !tag || data === undefined) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', keyFor(purpose), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** A signed, expiring value for round trips through another site (OAuth `state`). */
export function signState(payload: Record<string, string>, purpose: string, ttlSec = 600): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec })).toString('base64url');
  return `${body}.${createHmac('sha256', keyFor(purpose)).update(body).digest('base64url')}`;
}

export function readState(value: string, purpose: string): Record<string, string> | null {
  const [body, mac] = value.split('.');
  if (!body || !mac) return null;
  const expected = createHmac('sha256', keyFor(purpose)).update(body).digest();
  const actual = Buffer.from(mac, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Record<string, string> & { exp: number };
  return data.exp * 1000 > Date.now() ? data : null;
}
