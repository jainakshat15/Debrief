import { Bot, CalendarDays, Clock, Repeat } from 'lucide-react';
import {
  Avatar,
  Card,
  CardBody,
  CardHeader,
  Chip,
  CopyButton,
  EmptyState,
  Grid,
  Input,
  List,
  ListItem,
  Stack,
  StatusBadge,
} from '@/components/ui';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { formatDate, formatDateTime, formatRelative } from '@/lib/dates';
import { isEnabled } from '@/lib/features';
import { aiHelpersOn } from '@/lib/features/catalog';
import { recallEnabled } from '@/lib/recall';
import type { ClassTabProps } from '@/lib/features/types';
import { ClassGlance, ClassSharedWithYou } from '@/features/student_portal/ui';
import { InviteMoreButton, JoinButton, RsvpButtons } from './components/class-islands';
import { PLATFORM_LABEL, timeRange } from './components/class-bits';
import { getClass, scheduleFormOptions, type ClassDetail } from './server/queries';
import { WEEKDAY_LABELS } from './lib/recurrence';

const INVITE_STATUS = {
  accepted: { label: 'Accepted', tone: 'success' as const },
  pending: { label: 'Awaiting reply', tone: 'warning' as const },
  declined: { label: "Can't make it", tone: 'danger' as const },
};

function seriesText(c: ClassDetail) {
  if (!c.recurrence) return null;
  const days = c.recurrence.weekdays.length ? c.recurrence.weekdays.map((d) => WEEKDAY_LABELS[d]).join(', ') : 'Weekly';
  return `Repeats every ${days} until ${formatDate(`${c.recurrence.until}T12:00:00Z`, { timeZone: 'UTC' })}`;
}

/** "Details & invites" (teacher) / "Overview" (student): the scheduling tab of the class page. */
export default async function DetailsTab({ classId, audience }: ClassTabProps) {
  return audience === 'teacher' ? <TeacherDetails classId={classId} /> : <StudentOverview classId={classId} />;
}

async function TeacherDetails({ classId }: { classId: string }) {
  const ctx = await getTeacherContext();
  const c = await getClass(ctx, classId);
  const accepted = c.invites.filter((i) => i.status === 'accepted').length;
  const upcoming = c.phase === 'upcoming';
  const invitable = upcoming && c.canManage ? (await scheduleFormOptions(ctx)).students.filter((s) => !c.invites.some((i) => i.studentId === s.id)) : [];
  const botOn = recallEnabled() && isEnabled(ctx, 'recording');
  return (
    <Grid cols="main" gap="md" align="start">
      <Card>
        <CardHeader
          title="Invites"
          info="Everyone invited to this class. Replies come from the invite email or the student's class page."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-small text-ink-3">
                {accepted} of {c.invites.length} accepted
              </span>
              {upcoming && c.canManage && <InviteMoreButton classId={c.id} students={invitable} />}
            </div>
          }
        />
        <CardBody>
          {c.invites.length === 0 ? (
            <EmptyState size="compact" title="Nobody is invited yet" description="Invite students so they get the link and a reminder." />
          ) : (
            <List>
              {c.invites.map((i) => (
                <ListItem
                  key={i.studentId}
                  leading={<Avatar name={i.name} size="sm" decorative />}
                  title={i.name}
                  description={i.email}
                  meta={i.hasAccount ? undefined : 'No account yet · invited by email'}
                  trailing={<StatusBadge status={i.status} map={INVITE_STATUS} />}
                />
              ))}
            </List>
          )}
        </CardBody>
      </Card>
      <Stack gap="md">
        <Card>
          <CardHeader title="Joining details" />
          <CardBody>
            <Stack gap="sm">
              {c.meetingUrl ? (
                <div className="flex gap-2">
                  <Input value={c.meetingUrl} readOnly aria-label="Meeting link" className="font-mono" />
                  <CopyButton value={c.meetingUrl} label="Copy" />
                </div>
              ) : (
                <p className="text-small text-ink-3">No meeting link yet. Add one with “Edit class details”.</p>
              )}
              {c.meetingPlatform && <p className="text-small text-ink-2">{PLATFORM_LABEL[c.meetingPlatform]}</p>}
              {botOn && c.meetingUrl && upcoming && (
                <p className="flex items-center gap-2 text-small text-ink-2">
                  <Bot aria-hidden className="size-4" /> The class recorder joins at {timeRange(c.startsAt, c.durationMin, c.timeZone).split('–')[0]} and records the class.
                </p>
              )}
              <p className="text-small text-ink-3">
                {c.invitesSentAt ? `Invites sent ${formatRelative(c.invitesSentAt)}.` : 'No invites sent.'}
              </p>
            </Stack>
          </CardBody>
        </Card>
        {(c.recurrence || c.seriesId) && (
          <Card variant="soft">
            <CardBody>
              <p className="flex items-center gap-2 text-small text-ink-2">
                <Repeat aria-hidden className="size-4" /> {seriesText(c) ?? 'Part of a weekly series'}
              </p>
            </CardBody>
          </Card>
        )}
        {c.plannedTopics.length > 0 && (
          <Card>
            <CardHeader title="Planned topics" />
            <CardBody>
              <div className="flex flex-wrap gap-1.5">
                {c.plannedTopics.map((t) => (
                  <Chip key={t.id}>{t.name}</Chip>
                ))}
              </div>
            </CardBody>
          </Card>
        )}
        {(c.aiContext || c.description) && (
          <Card>
            <CardHeader title="Class context" info={aiHelpersOn(ctx.features) ? 'Notes the AI reads before it writes the summary and practice material.' : undefined} />
            <CardBody>
              <p className="whitespace-pre-wrap text-small text-ink-2">{c.aiContext || c.description}</p>
            </CardBody>
          </Card>
        )}
      </Stack>
    </Grid>
  );
}

async function StudentOverview({ classId }: { classId: string }) {
  const ctx = await getStudentContext();
  const c = await getClass(ctx, classId);
  const upcoming = c.phase === 'upcoming';
  const ref = { classId: c.id, orgId: c.orgId, teacherId: c.teacherId };
  // What the student has to do leads once the class happened; before it, the joining card comes first.
  const shared = <ClassSharedWithYou ctx={ctx} c={ref} />;
  return (
    <Grid cols="main" gap="md" align="start">
      <Stack gap="md">
        {!upcoming && shared}
        <Card>
        <CardHeader title={upcoming ? 'Upcoming class' : 'About this class'} />
        <CardBody>
          <Stack gap="md">
            <p className="flex items-center gap-2 text-body text-ink">
              <CalendarDays aria-hidden className="size-4 text-ink-3" />
              {formatDateTime(c.startsAt, { timeZone: ctx.timeZone })}
            </p>
            <p className="flex items-center gap-2 text-small text-ink-2">
              <Clock aria-hidden className="size-4 text-ink-3" />
              {c.durationMin} min{c.meetingPlatform ? ` · ${PLATFORM_LABEL[c.meetingPlatform]}` : ''}
              {ctx.timeZone !== c.timeZone ? ` · your time (${ctx.timeZone})` : ''}
            </p>
            {upcoming && <JoinButton meetingUrl={c.meetingUrl} startsAt={c.startsAt} durationMin={c.durationMin} timeZone={ctx.timeZone} />}
            {upcoming && c.status === 'scheduled' && <RsvpButtons classId={c.id} value={c.myRsvp} />}
            {c.status === 'cancelled' && <p className="text-small text-danger">This class was cancelled.</p>}
            {c.description && <p className="whitespace-pre-wrap text-small text-ink-2">{c.description}</p>}
          </Stack>
        </CardBody>
        </Card>
        {upcoming && shared}
      </Stack>
      <Stack gap="md">
        <ClassGlance ctx={ctx} c={ref} teacherName={c.teacherName} summaryHref={`/learn/classes/${c.id}?tab=summary`} />
        <Card>
          <CardHeader title="Teacher" />
          <CardBody>
            <div className="flex items-center gap-2">
              <Avatar name={c.teacherName} size="sm" decorative />
              <span className="text-small font-semibold text-ink">{c.teacherName}</span>
            </div>
          </CardBody>
        </Card>
        {c.plannedTopics.length > 0 && (
          <Card>
            <CardHeader title="What this class covers" />
            <CardBody>
              <div className="flex flex-wrap gap-1.5">
                {c.plannedTopics.map((t) => (
                  <Chip key={t.id}>{t.name}</Chip>
                ))}
              </div>
            </CardBody>
          </Card>
        )}
      </Stack>
    </Grid>
  );
}
