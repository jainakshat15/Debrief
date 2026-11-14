import { Suspense } from 'react';
import { FileUp, UserPlus } from 'lucide-react';
import { Button, Link, Page, PageHeader, SkeletonPage } from '@/components/ui';
import { insightsPage } from '@/features/student_insights/components/page-guard';
import { StudentsList, type StudentListState } from '@/features/student_insights/components/students-list';
import { scheduleNightly } from '@/features/student_insights/server/jobs';
import { studentsOverview } from '@/features/student_insights/server/service';
import { logger } from '@/lib/logger';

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
    const overview = await studentsOverview(ctx);
    // Keep the nightly falling-behind sweep running (idempotent; never blocks the page).
    scheduleNightly().catch((err: unknown) => logger.warn({ err }, 'student_insights: scheduling nightly sweep failed'));
    const batchParam = one(sp.batch) ?? null;
    const initial: StudentListState = {
      q: one(sp.q) ?? '',
      batch: overview.batches.some((b) => b.id === batchParam) ? batchParam : null,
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
              <Button asChild iconLeft={<FileUp />}>
                <Link href="/teach/batches?import=1" variant="plain">
                  Import from Excel or CSV
                </Link>
              </Button>
              <Button asChild variant="primary" iconLeft={<UserPlus />}>
                <Link href="/teach/batches?add=1" variant="plain">
                  Add student
                </Link>
              </Button>
            </>
          }
        />
        <StudentsList
          initial={initial}
          attendanceOn={overview.attendanceOn}
          batches={overview.batches}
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
            flag: r.flag,
          }))}
        />
      </Page>
    );
  });
}
