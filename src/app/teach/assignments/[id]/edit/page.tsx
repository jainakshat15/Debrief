import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Page, PageHeader } from '@/components/ui';
import { AssignmentForm } from '@/features/assignments/components/assignment-form';
import { editAssignmentInitial, formOptions } from '@/features/assignments/components/form-data';
import { teacherPage } from '@/features/assignments/components/page-guard';
import { FormSkeleton } from '@/features/assignments/components/skeletons';

export const metadata: Metadata = { title: 'Edit assignment' };

type Params = Promise<{ id: string }>;

export default function EditAssignmentPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<FormSkeleton title="Edit assignment" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Params }) {
  const { id } = await params;
  return teacherPage(`/teach/assignments/${id}/edit`, async (ctx) => {
    const options = await formOptions(ctx);
    const initial = await editAssignmentInitial(ctx, id, options);
    return (
      <Page width="narrow">
        <PageHeader
          title="Edit assignment"
          description={initial.title}
          backHref={`/teach/assignments/${id}`}
          backLabel="Back to the assignment"
        />
        <AssignmentForm options={options} initial={initial} />
      </Page>
    );
  });
}
