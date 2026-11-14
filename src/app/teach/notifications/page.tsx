import type { Metadata } from 'next';
import { Suspense } from 'react';
import { NotificationsPage, NotificationsSkeleton } from '@/features/notifications/components/notifications-page';

export const metadata: Metadata = { title: 'Notifications' };

export default function TeacherNotificationsRoute() {
  return (
    <Suspense fallback={<NotificationsSkeleton />}>
      <NotificationsPage audience="teacher" />
    </Suspense>
  );
}
