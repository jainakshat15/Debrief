import 'server-only';
import { CalendarCheck } from 'lucide-react';
import {
  Card,
  CardBody,
  EmptyState,
  List,
  ListItem,
  Page,
  PageHeader,
  Stat,
  StatGrid,
  StatusBadge,
} from '@/components/ui';
// eslint-disable-next-line no-restricted-imports -- recording's public UI entry (see src/features/recording/ui.ts)
import { FeatureOff } from '@/features/recording/ui';
import { getStudentContext } from '@/lib/context';
import { getMyAttendance } from '../server/service';

/** /learn/attendance — the student's own attendance history across their classes. */
export async function MyAttendancePage() {
  const ctx = await getStudentContext();
  if (!ctx.features.has('attendance')) {
    return (
      <Page>
        <FeatureOff feature="Attendance" audience="student" />
      </Page>
    );
  }
  const { rows, counts } = await getMyAttendance(ctx);
  const fmt = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: ctx.timeZone });
  return (
    <Page>
      <PageHeader title="Attendance" description="Classes you joined, from the recording bot and your teacher." />
      <StatGrid>
        <Stat
          label="Attendance"
          value={`${counts.rate}%`}
          hint={`${counts.attended} of ${counts.total} classes`}
          info="Classes you came to, on time or late, out of all your recorded classes."
          tone="accent"
        />
        <Stat label="Present" value={counts.present} tone="success" />
        <Stat label="Late" value={counts.late} tone="warning" />
        <Stat label="Absent" value={counts.absent} tone="danger" />
      </StatGrid>
      <Card padding="none">
        <CardBody>
          {rows.length === 0 ? (
            <EmptyState icon={<CalendarCheck />} title="No attendance yet" description="Attendance appears here after your classes are recorded." />
          ) : (
            <List>
              {rows.map((r) => (
                <ListItem
                  key={r.classId}
                  title={r.title}
                  description={`${fmt.format(new Date(r.startsAt))} · ${r.orgName}`}
                  meta={r.status === 'absent' ? undefined : `${r.minutes} min in class`}
                  trailing={<StatusBadge status={r.status} />}
                  href={`/learn/classes/${r.classId}`}
                />
              ))}
            </List>
          )}
        </CardBody>
      </Card>
    </Page>
  );
}
