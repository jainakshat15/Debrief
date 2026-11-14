import { defineRoute } from '@/lib/routes';
import { bellSnapshot } from '@/features/notifications/server/inbox';

/** The bell's unread count and newest notifications (polled while the app is open). */
export const GET = defineRoute({
  name: 'notifications.bell',
  auth: 'user',
  feature: 'notifications',
  handler: async ({ ctx }) => bellSnapshot(ctx.userId),
});
