/** Display helpers for the messenger (isomorphic, pure; unit-tested). */

const DAY = 86_400_000;

function dayKey(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** List timestamp: "6:05 pm" today, "Yesterday", "Tue" this week, else "12 Nov". */
export function msgWhen(iso: string, timeZone: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (dayKey(d, timeZone) === dayKey(now, timeZone)) return msgTime(iso, timeZone);
  if (dayKey(d, timeZone) === dayKey(new Date(now.getTime() - DAY), timeZone)) return 'Yesterday';
  if (now.getTime() - d.getTime() < 6 * DAY) {
    return new Intl.DateTimeFormat('en-IN', { timeZone, weekday: 'short' }).format(d);
  }
  return new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short' }).format(d);
}

export function msgTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
}

/** Day separator in a thread: "Today", "Yesterday" or "Thu, 12 Nov". */
export function msgDayLabel(iso: string, timeZone: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (dayKey(d, timeZone) === dayKey(now, timeZone)) return 'Today';
  if (dayKey(d, timeZone) === dayKey(new Date(now.getTime() - DAY), timeZone)) return 'Yesterday';
  return new Intl.DateTimeFormat('en-IN', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(d);
}

export function sameDay(a: string, b: string, timeZone: string): boolean {
  return dayKey(new Date(a), timeZone) === dayKey(new Date(b), timeZone);
}

/** 1480 → "24:40". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** A bubble continues the previous one when the same person wrote within 10 minutes. */
export function continuesPrevious(
  prev: { authorId: string | null; createdAt: string } | undefined,
  cur: { authorId: string | null; createdAt: string },
): boolean {
  if (!prev || prev.authorId !== cur.authorId) return false;
  return new Date(cur.createdAt).getTime() - new Date(prev.createdAt).getTime() < 10 * 60_000;
}

export const KIND_LABEL = { direct: 'Direct', group: 'Group', batch: 'Batch', class: 'Class' } as const;

export const KIND_TIP = {
  direct: 'A private chat with one person',
  group: 'A chat with a few students someone picked',
  batch: 'Everyone in the batch, including students who join it later',
  class: 'Everyone on the class list',
} as const;
