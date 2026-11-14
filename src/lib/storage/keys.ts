/** Storage key and filename helpers (pure). */

const MAX_FILENAME = 120;

/**
 * Makes a user-supplied filename safe for storage keys and Content-Disposition:
 * drops any path, control characters and reserved characters, collapses whitespace, keeps the extension,
 * and caps the length at 120 characters. Never returns an empty string.
 */
export function sanitizeFilename(input: string): string {
  const base = input.split(/[\\/]/).pop() ?? '';
  let name = base
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"|?*#%&{}$!'`@+=]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');
  if (name.length > MAX_FILENAME) {
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 && name.length - dot <= 12 ? name.slice(dot) : '';
    name = name.slice(0, MAX_FILENAME - ext.length).trimEnd() + ext;
  }
  return name || 'file';
}

/** Key-safe version of a filename (spaces → dashes). */
function keySegment(filename: string): string {
  return sanitizeFilename(filename).replace(/ /g, '-');
}

/** `org/<orgId|platform>/<purpose>/<fileId>/<sanitised filename>` */
export function buildStorageKey({
  orgId,
  purpose,
  fileId,
  filename,
}: {
  orgId: string | null;
  purpose: string;
  fileId: string;
  filename: string;
}): string {
  const safe = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '');
  return `org/${orgId ? safe(orgId) : 'platform'}/${safe(purpose)}/${safe(fileId)}/${keySegment(filename)}`;
}

/** RFC 6266 Content-Disposition with an ASCII fallback and a UTF-8 filename*. */
export function contentDisposition(disposition: 'inline' | 'attachment', filename?: string): string {
  if (!filename) return disposition;
  const safe = sanitizeFilename(filename);
  const ascii = safe.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}
