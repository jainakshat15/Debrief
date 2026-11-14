import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { Page, PageHeader, SkeletonPage } from '@/components/ui';
import { ItemEditor } from '@/features/content_library/components/item-editor';
import { CONTENT_TYPE_META } from '@/features/content_library/lib/content-types';
import { loadOr, teacherPage } from '@/features/content_library/page-guards';
import { flagsOf, toClassDTO } from '@/features/content_library/server/dto';
import { getItemDetail, loadSyllabusTree, teacherClasses } from '@/features/content_library/server/items';
import { levelOf } from '@/features/difficulty';

export const metadata: Metadata = { title: 'Edit content' };

export default function EditItemRoute(props: PageProps<'/teach/library/[itemId]/edit'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <EditItemPage params={props.params} />
    </Suspense>
  );
}

async function EditItemPage({ params }: { params: PageProps<'/teach/library/[itemId]/edit'>['params'] }) {
  const { itemId } = await params;
  const guard = await teacherPage(`/teach/library/${itemId}/edit`, ['content_library']);
  if (!guard.ok) return guard.node;
  const { ctx } = guard;
  const loaded = await loadOr(() => getItemDetail(ctx, itemId), 'teacher');
  if (!loaded.ok) return loaded.node;
  const { item, fileName } = loaded.data;
  if (item.type === 'quiz') redirect(`/teach/quizzes/${item.id}/edit`);
  const type = item.type;
  const [syllabus, classes] = await Promise.all([loadSyllabusTree(ctx), teacherClasses(ctx)]);
  return (
    <Page width="wide">
      <PageHeader
        backHref={`/teach/library/${item.id}`}
        backLabel={item.title}
        title={`Edit ${CONTENT_TYPE_META[type].label.toLowerCase()}`}
      />
      <ItemEditor
        mode="edit"
        itemId={item.id}
        type={type}
        orgId={ctx.orgId}
        flags={flagsOf(ctx)}
        syllabus={syllabus}
        classes={classes.map(toClassDTO)}
        initial={{
          title: item.title,
          description: item.description,
          classId: item.classId,
          subjectId: item.subjectId,
          chapterId: item.chapterId,
          topicIds: item.topicIds,
          difficulty: levelOf(item.difficulty),
          body: item.body,
          fileId: item.fileId,
          fileName,
        }}
      />
    </Page>
  );
}
