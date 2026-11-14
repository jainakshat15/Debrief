import { Timeline, type TimelineItem } from '@/components/ui';

const LABELS: Record<string, { title: string; tone?: TimelineItem['tone'] }> = {
  scheduled: { title: 'Bot scheduled' },
  rescheduled: { title: 'Moved to the new class time' },
  sent_now: { title: 'Bot sent to the meeting' },
  joining_call: { title: 'Bot is joining the meeting' },
  in_waiting_room: { title: 'Waiting to be let in', tone: 'warning' },
  in_call_not_recording: { title: 'In the meeting' },
  recording_permission_allowed: { title: 'Allowed to record', tone: 'success' },
  recording_permission_denied: { title: 'Not allowed to record', tone: 'danger' },
  in_call_recording: { title: 'Recording', tone: 'danger' },
  call_ended: { title: 'Left the meeting' },
  done: { title: 'Recording saved', tone: 'success' },
  fatal: { title: 'The bot hit a problem', tone: 'danger' },
  create_failed: { title: "Couldn't send the bot", tone: 'danger' },
  bot_missing: { title: 'Bot no longer available', tone: 'danger' },
  class_cancelled: { title: 'Bot removed: class cancelled' },
  not_recorded: { title: 'Bot removed' },
  uploaded: { title: 'Recording uploaded', tone: 'success' },
};

/** The bot's status history ("bot status timeline" on the Recording tab). */
export function BotTimeline({
  history,
  timeZone,
}: {
  history: readonly { code: string; subCode: string | null; at: string }[];
  timeZone: string;
}) {
  const fmt = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone });
  const items: TimelineItem[] = history
    .filter((h) => LABELS[h.code] || h.code.includes('.'))
    .map((h, i) => {
      const meta = LABELS[h.code] ?? { title: h.code.replace(/[._]/g, ' ') };
      return {
        id: `${h.code}-${i}`,
        title: meta.title,
        time: fmt.format(new Date(h.at)),
        dateTime: h.at,
        ...(meta.tone ? { tone: meta.tone } : {}),
        ...(h.subCode ? { description: h.subCode.replace(/_/g, ' ') } : {}),
      };
    });
  if (items.length === 0) return <p className="text-small text-ink-3">Nothing has happened yet.</p>;
  return <Timeline items={items} />;
}
