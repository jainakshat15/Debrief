import 'server-only';
import type { ReactNode } from 'react';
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
          return {
            id: w.id,
            column: w.column ?? 'main',
            node: <Widget userId={ctx.userId} studentIds={ctx.studentIds} />,
          };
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
        <HomeColumns blocks={blocks.filter((b) => b !== null)} />
      </Page>
    );
  });
}

type Block = { id: string; column: 'main' | 'side' | 'full'; node: ReactNode };

/**
 * Wide screens: full-width widgets above and below two independent columns (main | side), so a long "Your classes"
 * doesn't leave a hole next to a short "Due next". Phones: one column in `order` (the column wrappers dissolve with
 * `display: contents` and each widget keeps its place through CSS `order`).
 */
function HomeColumns({ blocks }: { blocks: Block[] }) {
  const firstColumn = blocks.findIndex((b) => b.column !== 'full');
  const placed = blocks.map((b, i) => ({ ...b, i }));
  const top = placed.filter((b) => b.column === 'full' && (firstColumn === -1 || b.i < firstColumn));
  const bottom = placed.filter((b) => b.column === 'full' && firstColumn !== -1 && b.i > firstColumn);
  const column = (which: 'main' | 'side') =>
    placed
      .filter((b) => b.column === which)
      .map((b) => (
        <div key={b.id} className="grid min-w-0 empty:hidden" style={{ order: b.i }}>
          {b.node}
        </div>
      ));
  const wrap = (b: (typeof placed)[number]) => (
    <div key={b.id} className="grid min-w-0 empty:hidden md:col-span-2" style={{ order: b.i }}>
      {b.node}
    </div>
  );
  return (
    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
      {top.map(wrap)}
      <div className="grid min-w-0 content-start gap-5 max-md:contents">{column('main')}</div>
      <div className="grid min-w-0 content-start gap-5 max-md:contents">{column('side')}</div>
      {bottom.map(wrap)}
    </div>
  );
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
