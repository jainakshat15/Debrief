/** Signing the desktop app in through the browser: the small shared pieces (see `src/lib/auth/desktop-link.ts`). */

/** What both screens show, so people can see they belong together. */
export function shortCode(challenge: string): string {
  const s = challenge
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .padEnd(6, '0');
  return `${s.slice(0, 3)}-${s.slice(3, 6)}`;
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

export async function newLink(): Promise<{ secret: string; challenge: string }> {
  const secret = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return { secret, challenge: base64url(new Uint8Array(hash)) };
}
