import type { ClassTabProps } from '@/lib/features/types';
import { StudentAttendanceTab, TeacherAttendanceTab } from './components/attendance-tab';

/** Class tab "Attendance" (teacher) / "My attendance" (student). Rendered inside <Suspense> by the class page. */
export default async function AttendanceTab({ classId, orgId, audience }: ClassTabProps) {
  return audience === 'teacher' ? <TeacherAttendanceTab classId={classId} orgId={orgId} /> : <StudentAttendanceTab classId={classId} />;
}
