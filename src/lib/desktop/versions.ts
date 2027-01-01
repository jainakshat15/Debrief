/** `1.10.0` is newer than `1.9.2`. Negative: a is older. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map((n) => Number.parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) {
    const d = (x?.[i] ?? 0) - (y?.[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/**
 * How many releases someone gets with the next restart. The app always goes straight to the newest one, so this only
 * says how far behind it is. `releases` may already list a version that isn't out yet: it isn't counted.
 */
export function pendingUpdates(releases: string[], current: string, newest: string | null): number {
  if (!newest || compareVersions(newest, current) <= 0) return 0;
  const between = releases.filter((v) => compareVersions(v, current) > 0 && compareVersions(v, newest) <= 0);
  return Math.max(between.length, 1);
}
