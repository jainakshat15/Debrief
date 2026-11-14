import type { Metadata } from 'next';
import { Suspense } from 'react';
import { MessagesPage, MessengerSkeleton } from '@/features/messaging/components/messages-page';

export const metadata: Metadata = { title: 'Messages' };

export default function StudentMessagesRoute({ searchParams }: PageProps<'/learn/messages'>) {
  return (
    <Suspense fallback={<MessengerSkeleton />}>
      <MessagesPage as="student" searchParams={searchParams} />
    </Suspense>
  );
}
