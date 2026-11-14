import 'server-only';
import { workToGradeSummary } from '@/features/assignments';
import type { TeacherContext } from '@/lib/context';
import { toDateKey, zonedParts } from '@/lib/dates';
import { isEnabled } from '@/lib/features';
import { classesToReview, upcomingClasses, waitingForReply } from './dashboard';

/** "Good morning" before 12:00, "Good afternoon" before 17:00, else "Good evening" (viewer's time zone). */
export function greeting(now: Date, timeZone: string): string {
  const { hour } = zonedParts(now, timeZone);
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many.replace('N', String(n)));

/** The header status line: "2 classes later today · 5 things need you". */
export async function homeStatus(ctx: TeacherContext, now = new Date()): Promise<string> {
  const [classes, review, replies, work] = await Promise.all([
    upcomingClasses(ctx, now),
    classesToReview(ctx),
    waitingForReply(ctx),
    // Optional integration: only when `assignments` is on (checked before use).
    isEnabled(ctx, 'assignments') ? workToGradeSummary(ctx) : Promise.resolve(null),
  ]);
  const parts: string[] = [];
  if (classes) {
    const today = toDateKey(now, ctx.timeZone);
    const todays = classes.filter((c) => toDateKey(c.startsAt, ctx.timeZone) === today);
    const live = todays.some((c) => c.status === 'recording' || c.status === 'bot_joining');
    const later = todays.filter((c) => c.status === 'scheduled' && c.startsAt.getTime() > now.getTime()).length;
    parts.push(
      live
        ? 'A class is in progress'
        : later
          ? plural(later, '1 class later today', 'N classes later today')
          : 'No more classes today',
    );
  }
  const needs =
    (work?.count ?? 0) +
    (review?.length ?? 0) +
    (replies ? replies.questions.length + replies.chats.reduce((n, c) => n + c.unread, 0) : 0);
  parts.push(needs ? plural(needs, '1 thing needs you', 'N things need you') : 'You’re all caught up');
  return parts.join(' · ');
}
