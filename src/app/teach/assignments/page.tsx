import { Award, Plus } from 'lucide-react';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Button, Link, Page, PageHeader, SkeletonTable } from '@/components/ui';
import { AssignmentList, type AssignmentListRow } from '@/features/assignments/components/assignment-list';
import { teacherPage } from '@/features/assignments/components/page-guard';
import { gradingQueue } from '@/features/assignments/server/grading';
import { topicNamesFor } from '@/features/assignments/server/student';
import { classSummaries, listAssignments } from '@/features/assignments/server/teacher';
import { formatDateTime } from '@/lib/dates';

export const metadata: Metadata = { title: 'Assignments' };

export default function AssignmentsPage() {
  return (
    <Suspense fallback={<AssignmentsSkeleton />}>
      <AssignmentsContent />
    </Suspense>
  );
}

function AssignmentsSkeleton() {
  return (
    <Page>
      <PageHeader title="Assignments" />
      <SkeletonTable rows={6} cols={6} label="Loading assignments" />
    </Page>
  );
}

async function AssignmentsContent() {
  return teacherPage('/teach/assignments', async (ctx) => {
    const now = new Date();
    const [list, queue] = await Promise.all([listAssignments(ctx, now), gradingQueue(ctx)]);
    const classes = await classSummaries(
      ctx,
      list.flatMap((l) => (l.assignment.classId ? [l.assignment.classId] : [])),
    );
    const topicNames = await Promise.all(list.map((l) => topicNamesFor(ctx.orgId, l.assignment.topicIds)));
    const rows: AssignmentListRow[] = list.map(({ assignment: a, audienceLabels, counts, regradeRequests }, i) => ({
      topics: topicNames[i] ?? [],
      id: a.id,
      title: a.title,
      status: a.status,
      difficulty: a.difficulty,
      files: a.attachmentFileIds.length,
      classId: a.classId,
      classTitle: a.classId ? (classes[a.classId]?.title ?? null) : null,
      audience: audienceLabels,
      assigned: counts.assigned,
      handedIn: counts.submitted + counts.late + counts.graded,
      toGrade: counts.toGrade,
      regrade: regradeRequests,
      missing: counts.missing,
      dueLabel: a.dueAt ? formatDateTime(a.dueAt, { timeZone: ctx.timeZone }) : null,
      dueAt: a.dueAt?.toISOString() ?? null,
      pastDue: a.dueAt !== null && a.dueAt.getTime() < now.getTime(),
      marks: a.marks,
    }));
    return (
      <Page>
        <PageHeader
          title="Assignments"
          description="Written work and file uploads you grade. Each one can be linked to a class, carry files for students, and has its own deadline and late policy."
          actions={
            <>
              <Button asChild variant="secondary" iconLeft={<Award aria-hidden />}>
                <Link href="/teach/grading" variant="plain">
                  Work to grade{queue.length ? ` · ${queue.length}` : ''}
                </Link>
              </Button>
              <Button asChild variant="primary" iconLeft={<Plus aria-hidden />}>
                <Link href="/teach/assignments/new" variant="plain">
                  New assignment
                </Link>
              </Button>
            </>
          }
        />
        <AssignmentList rows={rows} />
      </Page>
    );
  });
}
