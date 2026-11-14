import { MessageSquare } from 'lucide-react';
import { Badge, Button, Card, CardHeader, EmptyState, Link, List, ListItem } from '@/components/ui';
import { getStudentContext } from '@/lib/context';
import type { StudentHomeWidgetProps } from '@/lib/features/types';
import { ChatIcon } from './components/chat-icon';
import { portalOwners } from '@/features/student_portal';
import { listConversations } from './server/conversations';

/**
 * Student home block: chats with unread messages. Only conversations whose teacher has messaging and the portal on
 * are listed (listConversations applies that per teacher), so it disappears when no teacher has messaging.
 */
export default async function UnreadMessages(_props: StudentHomeWidgetProps) {
  const ctx = await getStudentContext();
  if ((await portalOwners(ctx, 'messaging')).length === 0) return null;
  const list = await listConversations(ctx);
  const unread = list.filter((c) => c.unread > 0 && !c.muted && !c.archived);
  const total = unread.reduce((n, c) => n + c.unread, 0);
  return (
    <Card data-widget="messaging.unread-messages">
      <CardHeader
        title="Messages"
        info="Chats with your teachers and batches that have messages you haven't read."
        actions={
          <Button asChild size="sm" variant="ghost">
            <Link href="/learn/messages" variant="plain">
              Open messages
            </Link>
          </Button>
        }
      />
      {unread.length === 0 ? (
        <EmptyState
          size="compact"
          icon={<MessageSquare />}
          title="No unread messages"
          description="Messages from your teachers and batch chats show up here."
        />
      ) : (
        <>
          <p className="mb-1 text-small text-ink-2">
            {total} unread message{total === 1 ? '' : 's'}
          </p>
          <List>
            {unread.slice(0, 4).map((c) => (
              <ListItem
                key={c.id}
                href={`/learn/messages?c=${c.id}`}
                leading={<ChatIcon kind={c.kind} title={c.title} size="sm" />}
                title={c.title}
                description={c.preview ?? undefined}
                trailing={<Badge tone="accent">{c.unread}</Badge>}
              />
            ))}
          </List>
        </>
      )}
    </Card>
  );
}
