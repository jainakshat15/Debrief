import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Page, PageHeader } from '@/components/ui';
import { AssignmentForm } from '@/features/assignments/components/assignment-form';
import { formOptions, newAssignmentInitial } from '@/features/assignments/components/form-data';
import { teacherPage } from '@/features/assignments/components/page-guard';
import { FormSkeleton } from '@/features/assignments/components/skeletons';

export const metadata: Metadata = { title: 'New assignment' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function NewAssignmentPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<FormSkeleton title="New assignment" />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const classId = typeof params.classId === 'string' ? params.classId : null;
  return teacherPage('/teach/assignments/new', async (ctx) => {
    const options = await formOptions(ctx);
    return (
      <Page width="narrow">
        <PageHeader
          title="New assignment"
          description="Students see it as soon as you send it. Save it as a draft to finish later."
          backHref="/teach/assignments"
          backLabel="All assignments"
        />
        <AssignmentForm options={options} initial={newAssignmentInitial(options, classId)} />
      </Page>
    );
  });
}
