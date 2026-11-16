import { Suspense } from 'react';
import { FileUp, UserPlus } from 'lucide-react';
import { Button, Page, PageHeader, SkeletonPage } from '@/components/ui';
import { AddStudentDialog, ImportStudentsDialog, type RosterBatch } from '@/features/_platform/client';
import { listBatches } from '@/features/_platform/server/batches';
import { insightsPage } from '@/features/student_insights/components/page-guard';
import { NOT_IN_BATCH } from '@/features/student_insights/components/list-filter';
import { StudentsList, type StudentListState } from '@/features/student_insights/components/students-list';
import { studentsOverview } from '@/features/student_insights/server/service';

export const metadata = { title: 'Students' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default function StudentsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<SkeletonPage label="Loading students" />}>
      <StudentsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function StudentsContent({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  return insightsPage('/teach/students', async (ctx) => {
    const [overview, manageable] = await Promise.all([studentsOverview(ctx), listBatches(ctx)]);
    const manageBatches: RosterBatch[] = manageable.map((b) => ({
      id: b.id,
      name: b.name,
      kind: b.kind,
      expectedSize: b.expectedSize,
      description: b.description,
    }));
    const batchParam = one(sp.batch) ?? null;
    const initial: StudentListState = {
      q: one(sp.q) ?? '',
      batch:
        (batchParam === NOT_IN_BATCH && overview.notInBatch > 0) || overview.batches.some((b) => b.id === batchParam)
          ? batchParam
          : null,
      sort: one(sp.sort) === 'risk' || one(sp.risk) === '1' ? 'risk' : 'name',
      risk: one(sp.risk) === '1',
    };
    return (
      <Page>
        <PageHeader
          title="Students"
          description="Put students into batches so you can schedule, share and plan for a whole batch at once. Open a profile to see attendance, work, marks and your private notes."
          actions={
            <>
              <ImportStudentsDialog
                batches={manageBatches}
                trigger={<Button iconLeft={<FileUp />}>Import from CSV</Button>}
              />
              <AddStudentDialog
                batches={manageBatches}
                trigger={
                  <Button variant="primary" iconLeft={<UserPlus />}>
                    Add student
                  </Button>
                }
              />
            </>
          }
        />
        <StudentsList
          initial={initial}
          attendanceOn={overview.attendanceOn}
          batches={overview.batches}
          manageBatches={manageBatches}
          rows={overview.rows.map((r) => ({
            id: r.student.id,
            name: r.student.name,
            email: r.student.email,
            phone: r.student.phone,
            batches: r.student.batches.map((b) => ({ id: b.id, name: b.name })),
            attendance: r.attendance,
            work: r.work,
            marksPct: r.marksPct,
            portal: r.portal,
            invitedAt: r.student.invitedAt?.toISOString() ?? null,
            flag: r.flag,
          }))}
        />
      </Page>
    );
  });
}
