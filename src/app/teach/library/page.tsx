import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Page, PageHeader, SkeletonPage } from '@/components/ui';
import { CreateMenu } from '@/features/content_library/components/create-menu';
import { LibraryBrowser } from '@/features/content_library/components/library-browser';
import { teacherPage } from '@/features/content_library/page-guards';
import { teacherBatches } from '@/features/content_library/server/audience';
import { flagsOf, toClassDTO, toItemDTO } from '@/features/content_library/server/dto';
import { listLibrary, loadSyllabusTree, teacherClasses } from '@/features/content_library/server/items';
import { parseLibraryQuery } from '@/features/content_library/lib/library-query';

export const metadata: Metadata = { title: 'Content library' };

export default function LibraryRoute({ searchParams }: PageProps<'/teach/library'>) {
  return (
    <Suspense fallback={<SkeletonPage label="Loading your library" />}>
      <LibraryPage searchParams={searchParams} />
    </Suspense>
  );
}

async function LibraryPage({ searchParams }: { searchParams: PageProps<'/teach/library'>['searchParams'] }) {
  const guard = await teacherPage('/teach/library', ['content_library']);
  if (!guard.ok) return guard.node;
  const { ctx } = guard;
  const flags = flagsOf(ctx);
  const initialQuery = parseLibraryQuery(await searchParams);
  const [items, syllabus, classes, batches] = await Promise.all([
    listLibrary(ctx),
    loadSyllabusTree(ctx),
    teacherClasses(ctx),
    teacherBatches(ctx),
  ]);
  const classDTOs = classes.map(toClassDTO);
  return (
    <Page width="wide">
      <PageHeader
        title="Content library"
        description="Everything you’ve made or uploaded, organised by your syllabus. Find it, see where it’s used, and share it with a batch."
        actions={<CreateMenu context={{}} flags={flags} syllabus={syllabus} classes={classDTOs} />}
      />
      <LibraryBrowser
        items={items.map((r) => toItemDTO(r, flags.difficultyOn))}
        syllabus={syllabus}
        classes={classDTOs}
        batches={batches}
        flags={flags}
        initialQuery={initialQuery}
      />
    </Page>
  );
}
