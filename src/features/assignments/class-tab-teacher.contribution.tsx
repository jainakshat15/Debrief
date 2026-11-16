import type { ClassTabProps } from '@/lib/features/types';
import { ClassSubmissionsTab } from './components/class-submissions-tab';

/** Class tab "Submissions" (teacher). Rendered inside <Suspense> by the class page. */
export default async function ClassSubmissionsTabContribution({ classId, orgId }: ClassTabProps) {
  return <ClassSubmissionsTab classId={classId} orgId={orgId} />;
}
