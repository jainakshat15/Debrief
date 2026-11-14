import 'server-only';
import { createHash, createHmac } from 'node:crypto';
import { getEnv } from '@/lib/env';

/**
 * Invite tokens. Only a hash of the token is stored (`invites.tokenHash`). The token itself is derived from the
 * invite id with the server secret, so a batch's invite link can be shown again at any time without storing it.
 * Rotating `BETTER_AUTH_SECRET` invalidates outstanding invite links (teachers can regenerate them).
 *
 * Tokens are 12 Crockford base32 characters (60 bits) — short enough to type as a join code ("ABCD-EFGH-JKMN").
 */
const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
export const TOKEN_LENGTH = 12;

function toBase32(bytes: Uint8Array, length: number): string {
  let out = '';
  let bits = 0;
  let value = 0;
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5 && out.length < length) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    if (out.length >= length) break;
  }
  return out;
}

export function inviteTokenFor(inviteId: string, secret = getEnv().auth.secret): string {
  const mac = createHmac('sha256', secret).update(`debrief:invite:v1:${inviteId}`).digest();
  return toBase32(mac, TOKEN_LENGTH);
}

export function hashInviteToken(token: string): string {
  return createHash('sha256').update(`debrief:invite-token:${token}`).digest('hex');
}

/**
 * Normalises what a person typed or pasted: a full invite link, a code with dashes/spaces, any case.
 * Returns null when it can't be a token. Crockford aliases (o→0, i/l→1) are mapped.
 */
export function normaliseInviteInput(input: string): string | null {
  let raw = input.trim();
  const fromUrl = raw.match(/\/invite\/([^/?#\s]+)/i);
  if (fromUrl?.[1]) raw = fromUrl[1];
  const cleaned = raw
    .toLowerCase()
    .replace(/[\s-]/g, '')
    .replace(/o/g, '0')
    .replace(/[il]/g, '1')
    .replace(/u/g, 'v');
  if (cleaned.length !== TOKEN_LENGTH) return null;
  for (const ch of cleaned) if (!ALPHABET.includes(ch)) return null;
  return cleaned;
}

/** "abcdefghjkmn" → "ABCD-EFGH-JKMN" */
export function formatJoinCode(token: string): string {
  return (token.toUpperCase().match(/.{1,4}/g) ?? [token]).join('-');
}
