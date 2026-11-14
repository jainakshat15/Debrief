import type { ClassTabProps } from '@/lib/features/types';
import { StudentSummaryTab, TeacherSummaryTab } from './components/summary-tab';

/** Class tab "Summary" (teacher and student). Rendered inside <Suspense> by the class page. */
export default async function SummaryTab({ classId, orgId, audience }: ClassTabProps) {
  return audience === 'teacher' ? <TeacherSummaryTab classId={classId} orgId={orgId} /> : <StudentSummaryTab classId={classId} />;
}
