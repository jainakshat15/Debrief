import 'server-only';
import { Suspense, type ComponentType } from 'react';
import { AssistantLauncher } from '@/components/shell';
import { EmptyState } from '@/components/ui';
import { NotificationsBell } from '@/features/notifications/ui';

/**
 * Shell slots that other features fill. The shells render a slot only when its feature is effective
 * (`notifications` / `assistant`); the slot then renders the feature's component when one is registered here,
 * else a working default.
 *
 * To plug a feature's component in, add its loader below (one line, done by the integrator at merge):
 *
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

export const SHELL_SLOTS: { assistantPanel: SlotLoader | null } = {
  assistantPanel: () => import('@/features/assistant/components/assistant-panel'),
};

/**
 * Bell in the top bar: the notifications feature's live bell (unread badge with polling, popover with one-click
 * actions). It renders nothing when `notifications` is off for the viewer.
 */
export function NotificationsSlot(props: ShellSlotProps) {
  return (
    <Suspense fallback={null}>
      <NotificationsBell audience={props.audience} />
    </Suspense>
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
