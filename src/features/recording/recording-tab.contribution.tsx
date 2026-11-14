import type { ClassTabProps } from '@/lib/features/types';
import { StudentRecordingTab, TeacherRecordingTab } from './components/recording-tab';

/** Class tab "Recording" (teacher and student). Rendered by the class page inside <Suspense>. */
export default async function RecordingTab({ classId, audience }: ClassTabProps) {
  return audience === 'teacher' ? <TeacherRecordingTab classId={classId} /> : <StudentRecordingTab classId={classId} />;
}
