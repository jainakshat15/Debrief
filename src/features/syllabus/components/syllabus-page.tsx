import 'server-only';
import { Page } from '@/components/ui';
import { isEnabled } from '@/lib/features';
import { getSyllabusTree } from '../server/service';
import { FeatureOffPage, teacherPageContext } from './page-helpers';
import { SyllabusEditor } from './syllabus-editor';

/** /teach/syllabus */
export async function SyllabusPage({ subjectId }: { subjectId: string | undefined }) {
  const ctx = await teacherPageContext('/teach/syllabus');
  if (!isEnabled(ctx, 'syllabus')) return <FeatureOffPage feature="syllabus" />;
  const tree = await getSyllabusTree(ctx);
  return (
    <Page>
      <SyllabusEditor subjects={tree.subjects} batches={tree.batches} initialSubjectId={subjectId ?? null} />
    </Page>
  );
}
