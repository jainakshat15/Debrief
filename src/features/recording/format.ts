/** Isomorphic helpers for recording timestamps ("12:34", "1:02:03"). */

export function fmtClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** "12:34" / "1:02:03" / "75" → seconds; null when not a time. */
export function parseClock(value: string): number | null {
  const s = value.trim();
  if (!/^\d{1,3}(:\d{1,2}){0,2}$/.test(s)) return null;
  return s.split(':').reduce((acc, part) => acc * 60 + Number(part), 0);
}

/** "45 min", "1 h 05 min". */
export function fmtMinutes(totalSec: number): string {
  const min = Math.round(totalSec / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

/** Tailwind classes for the n-th topic colour (chart series tokens, theme aware). */
export const TOPIC_BG = ['bg-data-1', 'bg-data-2', 'bg-data-3', 'bg-data-4', 'bg-data-5', 'bg-data-6'] as const;
export const TOPIC_TEXT = ['text-data-1', 'text-data-2', 'text-data-3', 'text-data-4', 'text-data-5', 'text-data-6'] as const;

export function topicBg(index: number): string {
  return TOPIC_BG[((index % TOPIC_BG.length) + TOPIC_BG.length) % TOPIC_BG.length] ?? 'bg-data-1';
}
