import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { z } from 'zod';
import { Page, PageHeader, SkeletonPage } from '@/components/ui';
import { CONTENT_TYPES } from '@/db/schema/content';
import { ItemEditor } from '@/features/content_library/components/item-editor';
import { CONTENT_TYPE_META } from '@/features/content_library/lib/content-types';
import { teacherPage } from '@/features/content_library/page-guards';
import { flagsOf, toClassDTO } from '@/features/content_library/server/dto';
import { loadSyllabusTree, teacherClasses } from '@/features/content_library/server/items';

export const metadata: Metadata = { title: 'New content' };

const query = z.object({
  type: z.enum(CONTENT_TYPES).catch('notes'),
  classId: z.string().optional().catch(undefined),
  subjectId: z.string().optional().catch(undefined),
  chapterId: z.string().optional().catch(undefined),
  topicId: z.string().optional().catch(undefined),
});

export default function NewItemRoute(props: PageProps<'/teach/library/new'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <NewItemPage searchParams={props.searchParams} />
    </Suspense>
  );
}

async function NewItemPage({
  searchParams,
}: {
  searchParams: PageProps<'/teach/library/new'>['searchParams'];
}) {
  const raw = await searchParams;
  const q = query.parse(
    Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])),
  );
  if (q.type === 'quiz') {
    const params = new URLSearchParams();
    if (q.classId) params.set('classId', q.classId);
    redirect(`/teach/quizzes/new${params.size ? `?${params}` : ''}`);
  }
  const guard = await teacherPage('/teach/library/new', ['content_library']);
  if (!guard.ok) return guard.node;
  const { ctx } = guard;
  const [syllabus, classes] = await Promise.all([loadSyllabusTree(ctx), teacherClasses(ctx)]);
  const cls = classes.find((c) => c.id === q.classId) ?? null;
  let subjectId = cls?.subjectId ?? q.subjectId ?? null;
  let chapterId = cls?.chapterId ?? q.chapterId ?? null;
  let topicIds = cls?.topicIds ?? [];
  if (q.topicId) {
    for (const s of syllabus.subjects)
      for (const c of s.chapters)
        if (c.topics.some((t) => t.id === q.topicId)) {
          subjectId = s.id;
          chapterId = c.id;
          topicIds = [q.topicId];
        }
  }
  if (chapterId && !subjectId)
    subjectId = syllabus.subjects.find((s) => s.chapters.some((c) => c.id === chapterId))?.id ?? null;
  const meta = CONTENT_TYPE_META[q.type];
  const type = q.type;
  return (
    <Page width="wide">
      <PageHeader
        backHref={cls ? `/teach/classes/${cls.id}?tab=content` : '/teach/library'}
        backLabel={cls ? cls.title : 'Content library'}
        title={type === 'file' ? 'Upload a file' : `New ${meta.label.toLowerCase()}`}
        description={meta.description}
      />
      <ItemEditor
        mode="create"
        type={type}
        orgId={ctx.orgId}
        flags={flagsOf(ctx)}
        syllabus={syllabus}
        classes={classes.map(toClassDTO)}
        initial={{
          title: '',
          description: null,
          classId: cls?.id ?? null,
          subjectId,
          chapterId,
          topicIds,
          difficulty: meta.itemDifficulty ? 'medium' : null,
          body: null,
          fileId: null,
          fileName: null,
        }}
      />
    </Page>
  );
}
