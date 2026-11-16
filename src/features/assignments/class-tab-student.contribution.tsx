import type { ClassTabProps } from '@/lib/features/types';
import { StudentClassAssignmentsTab } from './components/student/class-assignments-tab';

/** Class tab "Assignments" (student). Rendered inside <Suspense> by the class page. */
export default async function ClassAssignmentsTab({ classId, orgId }: ClassTabProps) {
  return <StudentClassAssignmentsTab classId={classId} orgId={orgId} />;
}
