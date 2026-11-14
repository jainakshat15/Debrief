import 'server-only';
import { CalendarCheck } from 'lucide-react';
import { Card, CardBody, CardHeader, DescriptionList, EmptyState, StatusBadge } from '@/components/ui';
// eslint-disable-next-line no-restricted-imports -- recording's public UI entry (see src/features/recording/ui.ts)
import { FeatureOff, fmtMinutes, platformLabel, tabErrorState } from '@/features/recording/ui';
import { teacherContextForTab } from '@/features/recording';
import { getStudentContext } from '@/lib/context';
import { isEnabled } from '@/lib/features/engine';
import { getMyClassAttendance, getTeacherAttendance } from '../server/service';
import { AttendanceBoard } from './attendance-board';

async function load<T>(fn: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: unknown }> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    return { ok: false, error };
  }
}

export async function TeacherAttendanceTab({ classId, orgId }: { classId: string; orgId?: string }) {
  const ctx = await teacherContextForTab(orgId);
  if (!isEnabled(ctx, 'attendance')) return <FeatureOff feature="Automatic attendance" audience="teacher" />;
  const res = await load(() => getTeacherAttendance(ctx, classId));
  if (!res.ok) return tabErrorState(res.error, 'Automatic attendance', 'teacher');
  return <AttendanceBoard data={res.data} platform={platformLabel(res.data.meetingPlatform)} timeZone={ctx.timeZone} />;
}

const STATUS_COPY: Record<string, string> = {
  present: 'You were in this class.',
  late: 'You joined this class late.',
  absent: 'You missed this class. Catch up with the recording and summary.',
  excused: 'Your teacher excused you from this class.',
};

export async function StudentAttendanceTab({ classId }: { classId: string }) {
  const res = await load(async () => {
    const ctx = await getStudentContext();
    return { ctx, data: await getMyClassAttendance(ctx, classId) };
  });
  if (!res.ok) return tabErrorState(res.error, 'Attendance', 'student');
  const { ctx, data } = res.data;
  if (!data.row) {
    return (
      <EmptyState icon={<CalendarCheck />} title="Attendance not taken yet" description="It appears here after the class is recorded." />
    );
  }
  const fmt = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: ctx.timeZone });
  return (
    <Card>
      <CardHeader title="My attendance" description={STATUS_COPY[data.row.status]} actions={<StatusBadge status={data.row.status} />} />
      <CardBody>
        <DescriptionList
          columns={2}
          items={[
            { term: 'Joined at', description: data.row.joinedAt ? fmt.format(new Date(data.row.joinedAt)) : 'Didn’t join' },
            { term: 'Time in class', description: `${data.row.minutes} of ${data.cls.durationMin} min` },
            { term: 'You spoke for', description: data.row.talkSec ? fmtMinutes(data.row.talkSec) : 'You didn’t speak' },
            { term: 'Left early', description: data.row.leftEarly ? 'Yes' : 'No' },
          ]}
        />
      </CardBody>
    </Card>
  );
}
