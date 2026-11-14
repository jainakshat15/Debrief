import 'server-only';
import { and, desc, eq } from 'drizzle-orm';
import type { ComponentType } from 'react';
import { AssistantLauncher, NotificationBell } from '@/components/shell';
import { EmptyState, Link, List, ListItem } from '@/components/ui';
import { notifications } from '@/db/schema';
import { getDb } from '@/lib/db';
import { formatRelative } from '@/lib/dates';
import { unreadCount } from '@/lib/notifications';

/**
 * Shell slots that other features fill. The shells render a slot only when its feature is effective
 * (`notifications` / `assistant`); the slot then renders the feature's component when one is registered here,
 * else a working default.
 *
 * To plug a feature's component in, add its loader below (one line, done by the integrator at merge):
 *
 *   notificationsPanel: () => import('@/features/notifications/components/bell-panel'),
 *   assistantPanel: () => import('@/features/assistant/components/assistant-panel'),
 *
 * Components receive `ShellSlotProps`.
 */
export interface ShellSlotProps {
  userId: string;
  /** Active workspace for teachers; null for students. */
  orgId: string | null;
  audience: 'teacher' | 'student';
}

type SlotLoader = () => Promise<{ default: ComponentType<ShellSlotProps> }>;

export const SHELL_SLOTS: { notificationsPanel: SlotLoader | null; assistantPanel: SlotLoader | null } = {
  notificationsPanel: null,
  assistantPanel: null,
};

/** Bell in the top bar. Default panel: the five latest notifications with links. */
export async function NotificationsSlot(props: ShellSlotProps) {
  const count = await unreadCount(props.userId);
  if (SHELL_SLOTS.notificationsPanel) {
    const { default: Panel } = await SHELL_SLOTS.notificationsPanel();
    return (
      <NotificationBell count={count}>
        <Panel {...props} />
      </NotificationBell>
    );
  }
  const rows = await getDb()
    .select({
      id: notifications.id,
      title: notifications.title,
      body: notifications.body,
      href: notifications.href,
      createdAt: notifications.createdAt,
      readAt: notifications.readAt,
    })
    .from(notifications)
    .where(and(eq(notifications.userId, props.userId)))
    .orderBy(desc(notifications.createdAt))
    .limit(5);
  const allHref = props.audience === 'teacher' ? '/teach/notifications' : '/learn/notifications';
  return (
    <NotificationBell count={count}>
      <div className="grid gap-1 p-2">
        <div className="flex items-center justify-between px-2 pt-1">
          <p className="eyebrow">Notifications</p>
          <Link href={allHref} className="text-small">
            See all
          </Link>
        </div>
        {rows.length === 0 ? (
          <EmptyState size="compact" title="You're all caught up" description="New activity shows up here." />
        ) : (
          <List variant="plain">
            {rows.map((n) => (
              <ListItem
                key={n.id}
                title={n.title}
                description={n.body ?? undefined}
                meta={formatRelative(n.createdAt)}
                href={n.href ?? allHref}
                selected={!n.readAt}
              />
            ))}
          </List>
        )}
      </div>
    </NotificationBell>
  );
}

/** Floating assistant launcher. Default panel explains what it will do until the assistant feature fills it. */
export async function AssistantSlot(props: ShellSlotProps) {
  if (SHELL_SLOTS.assistantPanel) {
    const { default: Panel } = await SHELL_SLOTS.assistantPanel();
    return (
      <AssistantLauncher subtitle="Ask about your classes, students and work">
        <Panel {...props} />
      </AssistantLauncher>
    );
  }
  return (
    <AssistantLauncher subtitle="Ask about your classes, students and work">
      <div className="p-4">
        <EmptyState
          size="compact"
          title="The assistant is getting ready"
          description="Soon you can ask it to find a class, plan a week or draft a quiz from here."
        />
      </div>
    </AssistantLauncher>
  );
}
