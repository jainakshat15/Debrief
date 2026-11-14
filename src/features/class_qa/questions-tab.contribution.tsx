import type { ClassTabProps } from '@/lib/features/types';
import { StudentQuestionsTab, TeacherQuestionsTab } from './components/questions-views';

/** Class tab "Questions" (teacher and student). Rendered inside <Suspense> by the class page. */
export default async function QuestionsTab({ classId, orgId, audience }: ClassTabProps) {
  return audience === 'teacher' ? <TeacherQuestionsTab classId={classId} orgId={orgId} /> : <StudentQuestionsTab classId={classId} />;
}
