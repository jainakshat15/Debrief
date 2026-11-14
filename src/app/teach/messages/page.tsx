import type { Metadata } from 'next';
import { Suspense } from 'react';
import { MessagesPage, MessengerSkeleton } from '@/features/messaging/components/messages-page';

export const metadata: Metadata = { title: 'Messages' };

export default function TeacherMessagesRoute({ searchParams }: PageProps<'/teach/messages'>) {
  return (
    <Suspense fallback={<MessengerSkeleton />}>
      <MessagesPage as="teacher" searchParams={searchParams} />
    </Suspense>
  );
}
