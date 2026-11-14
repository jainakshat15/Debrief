/** Small display helpers shared by assignment components (isomorphic). */

/** "just now", "12 min", "3 h", "2 d", "5 w" — compact age for queues and tiles. */
export function shortAgo(at: Date | string | null | undefined, now: Date = new Date()): string {
  if (!at) return '—';
  const ms = now.getTime() - new Date(at).getTime();
  const min = Math.max(0, Math.round(ms / 60_000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 14) return `${d} d ago`;
  return `${Math.round(d / 7)} w ago`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** Hours between a reminder and the due date, snapped to the form's options. */
export function reminderHours(dueAt: Date | null, remindAt: Date | null): number {
  if (!dueAt || !remindAt) return 0;
  const h = Math.round((dueAt.getTime() - remindAt.getTime()) / 3_600_000);
  const options = [2, 24, 48];
  return options.reduce((best, o) => (Math.abs(o - h) < Math.abs(best - h) ? o : best), 24);
}
