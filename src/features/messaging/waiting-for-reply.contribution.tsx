import { MessageSquare } from 'lucide-react';
import { Stat } from '@/components/ui';
import { formatRelative } from '@/lib/dates';
import { isFeatureEnabledFor } from '@/lib/features/engine';
import type { DashboardWidgetProps } from '@/lib/features/types';
import { waitingForReply } from './server/conversations';

/** Dashboard counter: chats whose newest message is from a student. */
export default async function WaitingForReplyCounter({ orgId, teacherId }: DashboardWidgetProps) {
  if (!(await isFeatureEnabledFor({ teacherId, orgId }, 'messaging'))) return null;
  const { count, oldest } = await waitingForReply({ userId: teacherId, orgId });
  return (
    <Stat
      label="Waiting for your reply"
      value={count}
      hint={count ? `Oldest ${formatRelative(oldest ?? new Date())}` : 'All replied'}
      info="Chats where the newest message is from a student. Archived chats aren't counted."
      tone={count ? 'info' : undefined}
      icon={<MessageSquare aria-hidden />}
      href="/teach/messages"
    />
  );
}
