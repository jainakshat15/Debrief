import 'server-only';
import { MessageCircle, Sparkles } from 'lucide-react';
import { Stat } from '@/components/ui';
import type { TeacherContext } from '@/lib/context';
import { classesToReview, waitingForReply } from '../server/dashboard';

/**
 * Built-in versions of counters owned by other features (used until their own contribution renders something).
 * Each is gated on the owning feature through the data function (null = off → no tile).
 */
export async function ClassesToReviewCounter({ ctx }: { ctx: TeacherContext }) {
  const rows = await classesToReview(ctx);
  if (rows === null) return null;
  return (
    <Stat
      label="Classes to review"
      value={rows.length}
      tone={rows.length ? 'accent' : 'neutral'}
      icon={<Sparkles aria-hidden />}
      hint={rows.length ? 'Recorded, not shared yet' : 'All classes reviewed'}
      info="Recorded classes the AI has processed. Answer a few quick questions so Debrief can write the summary and practice material. Students see nothing yet."
      href="/teach/classes?status=needs_review"
    />
  );
}

export async function WaitingForReplyCounter({ ctx }: { ctx: TeacherContext }) {
  const data = await waitingForReply(ctx);
  if (data === null) return null;
  const messages = data.chats.reduce((n, c) => n + c.unread, 0);
  const total = messages + data.questions.length;
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  return (
    <Stat
      label="Waiting for your reply"
      value={total}
      tone={total ? 'info' : 'neutral'}
      icon={<MessageCircle aria-hidden />}
      hint={total ? `${plural(data.questions.length, 'question')} · ${plural(messages, 'message')}` : 'Inbox clear'}
      info="Student questions on your classes you haven’t replied to, plus unread chat messages. A reply from another student doesn’t count."
      href="/teach/messages"
    />
  );
}
