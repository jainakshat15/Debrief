import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Page, PageHeader, SkeletonTable } from '@/components/ui';
import { shortAgo } from '@/features/assignments/components/format';
import { GradingQueueTable, type QueueRowView } from '@/features/assignments/components/grading-queue-table';
import { teacherPage } from '@/features/assignments/components/page-guard';
import { gradingQueue } from '@/features/assignments/server/grading';

export const metadata: Metadata = { title: 'Work to grade' };

const DESCRIPTION = 'Oldest first. Students see grades as soon as you save them.';

export default function GradingPage() {
  return (
    <Suspense
      fallback={
        <Page>
          <PageHeader title="Work to grade" description={DESCRIPTION} />
          <SkeletonTable rows={6} cols={5} label="Loading work to grade" />
        </Page>
      }
    >
      <Content />
    </Suspense>
  );
}

async function Content() {
  return teacherPage('/teach/grading', async (ctx) => {
    const now = new Date();
    const queue = await gradingQueue(ctx);
    const rows: QueueRowView[] = queue.map((q) => ({
      kind: q.kind,
      id: q.id,
      title: q.title,
      studentName: q.studentName,
      submittedAgo: shortAgo(q.submittedAt, now),
      submittedAt: q.submittedAt?.toISOString() ?? null,
      late: q.late,
      regrade: q.regrade,
      href: q.href,
      marks: q.marks,
    }));
    return (
      <Page>
        <PageHeader
          title="Work to grade"
          description={DESCRIPTION}
          backHref="/teach/assignments"
          backLabel="All assignments"
          info={
            ctx.features.has('quizzes')
              ? 'Student submissions that need a mark from you: assignments, regrade requests and written quiz answers. Quiz questions with set answers mark themselves and are not counted.'
              : 'Student submissions that need a mark from you, and regrade requests.'
          }
        />
        <GradingQueueTable rows={rows} />
      </Page>
    );
  });
}
