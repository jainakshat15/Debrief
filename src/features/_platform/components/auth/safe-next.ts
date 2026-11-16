const BASE = 'https://debrief.invalid';

/**
 * Only same-site relative paths are allowed as a post-sign-in destination (no open redirects). Rejects control
 * characters and whitespace (browsers drop tabs/newlines, so `/\t/evil.com` would become `//evil.com`), backslashes,
 * protocol-relative paths and anything that resolves to another origin; returns the normalised path.
 */
export function safeNext(next: string | null | undefined): string | null {
  if (!next) return null;
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
  if (/[\u0000- \u007f-\u009f\\]/.test(next)) return null;
  if (!next.startsWith('/') || next.startsWith('//')) return null;
  let url: URL;
  try {
    url = new URL(next, BASE);
  } catch {
    return null;
  }
  if (url.origin !== BASE) return null;
  const path = `${url.pathname}${url.search}${url.hash}`;
  if (path.startsWith('//') || path.startsWith('/api/') || path === '/api') return null;
  return path;
}
