import 'server-only';
import { Fragment } from 'react';
import { Mail } from 'lucide-react';
import { EmptyState, Page, PageHeader, SkeletonCard, SkeletonRegion, Skeleton } from '@/components/ui';
import { getContributions } from '@/features/registry';
import { getStudentContext } from '@/lib/context';
import { logger } from '@/lib/logger';
import { guardPage } from './guard';

/**
 * The student home (/learn). Renders the `studentHomeWidgets` contributions of the features the student's teachers
 * have on (union), in `order`, in a two-column grid (one column on handhelds). Each widget re-checks its feature per
 * teacher and returns null when it has nothing to show for this student; a widget that crashes is skipped (logged)
 * instead of breaking the page.
 */
export async function StudentHomePage() {
  return guardPage('student', '/learn', async () => {
    const ctx = await getStudentContext();
    const first = ctx.viewer.name.trim().split(/\s+/)[0] ?? ctx.viewer.name;
    if (!ctx.portal) {
      return (
        <Page>
          <PageHeader title={`Hi ${first}`} />
          <EmptyState
            icon={<Mail />}
            title="Your teachers send everything by email"
            description="Your teachers haven't turned on the student app, so classes, summaries and work come to your inbox instead."
          />
        </Page>
      );
    }
    const widgets = getContributions(ctx.features, 'studentHomeWidgets');
    const blocks = await Promise.all(
      widgets.map(async (w) => {
        try {
          const mod = await w.load();
          const Widget = mod.default;
          return { id: w.id, node: <Widget userId={ctx.userId} studentIds={ctx.studentIds} /> };
        } catch (err) {
          logger.error({ err, widget: w.id }, 'student home: widget failed to load');
          return null;
        }
      }),
    );
    return (
      <Page>
        <PageHeader
          title={`Hi ${first}`}
          description="Everything your teachers shared with you, with deadlines and marks."
        />
        <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
          {blocks.map((b) => (b ? <Fragment key={b.id}>{b.node}</Fragment> : null))}
        </div>
      </Page>
    );
  });
}

export function StudentHomeSkeleton() {
  return (
    <Page>
      <SkeletonRegion label="Loading your home">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </SkeletonRegion>
      <div className="grid gap-5 md:grid-cols-2">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    </Page>
  );
}
