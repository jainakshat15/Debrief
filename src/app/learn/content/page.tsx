import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Page, PageHeader, SkeletonPage } from '@/components/ui';
import { studentPage } from '@/features/content_library/page-guards';
import { listStudentContent } from '@/features/content_library/server/student';
import { ContentList, type ContentListRow } from './_components/content-list';

export const metadata: Metadata = { title: 'Content' };

function isPast(d: Date): boolean {
  return d.getTime() < Date.now();
}

export default function StudentContentPage() {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <StudentContent />
    </Suspense>
  );
}

async function StudentContent() {
  const guard = await studentPage('/learn/content', ['content_library']);
  if (!guard.ok) return guard.node;
  const rows = await listStudentContent(guard.ctx);
  const list: ContentListRow[] = rows.map((r) => ({
    id: r.id,
    type: r.type,
    title: r.title,
    teacherName: r.teacherName,
    difficulty: r.showDifficulty ? r.difficulty : null,
    dueAt: r.dueAt?.toISOString() ?? null,
    overdue: !!r.dueAt && isPast(r.dueAt) && r.progress !== 'done',
    message: r.message,
    progress: r.progress,
    sharedAt: r.sharedAt.toISOString(),
  }));
  return (
    <Page>
      <PageHeader
        title="Content"
        description="Notes, flashcards and practice your teachers shared with you. Open one to study it, then mark it as complete."
      />
      <ContentList rows={list} timeZone={guard.ctx.timeZone} />
    </Page>
  );
}
