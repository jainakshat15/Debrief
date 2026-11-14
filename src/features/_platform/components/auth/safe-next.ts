/** Only same-site relative paths are allowed as a post-sign-in destination (no open redirects). */
export function safeNext(next: string | null | undefined): string | null {
  if (!next) return null;
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null;
  if (next.startsWith('/api/')) return null;
  return next;
}
