import { Suspense } from 'react';
import {
  Activity,
  BookOpenCheck,
  CalendarCheck,
  CircleCheck,
  ClipboardCheck,
  ListTodo,
  Mail,
  MessageSquare,
  Phone,
  Send,
  Star,
} from 'lucide-react';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  DifficultyBadge,
  EmptyState,
  Link,
  Meter,
  Page,
  SkeletonPage,
  Stack,
  Stat,
  StatGrid,
  Timeline,
  Tooltip,
  type TimelineItem,
} from '@/components/ui';
import { AddToBatchButton, InviteStudentButton, RowBatches, type RosterBatch } from '@/features/_platform/client';
import { listBatches } from '@/features/_platform/server/batches';
import { ActionItemsCard } from '@/features/student_insights/components/action-items-card';
import { FlagAlert } from '@/features/student_insights/components/flag-alert';
import { studentActionItems } from '@/features/student_insights/server/action-items';
import { NotesPanel } from '@/features/student_insights/components/notes-panel';
import { insightsPage } from '@/features/student_insights/components/page-guard';
import {
  ClassesTable,
  WorkTable,
  type AttendanceStatus,
} from '@/features/student_insights/components/profile-tables';
import { firstName as firstNameOf } from '@/features/student_insights/components/risk-badge';
import { noteClassOptions, studentProfile } from '@/features/student_insights/server/service';
import { formatDate, formatDateTime, formatRelative } from '@/lib/dates';
import { zId } from '@/lib/validation';

export const metadata = { title: 'Student' };

type Params = Promise<{ id: string }>;

export default function StudentProfilePage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<SkeletonPage label="Loading student" />}>
      <ProfileContent params={params} />
    </Suspense>
  );
}

const ACTIVITY_TONE = {
  submitted: 'accent',
  graded: 'success',
  quiz: 'info',
  attended: 'success',
  late: 'warning',
  joined: 'neutral',
} as const;

async function ProfileContent({ params }: { params: Params }) {
  const { id } = await params;
  return insightsPage(`/teach/students/${id}`, async (ctx) => {
    const parsed = zId('stu').safeParse(id);
    if (!parsed.success) {
      return <NotInSchool />;
    }
    let p: Awaited<ReturnType<typeof studentProfile>>;
    try {
      p = await studentProfile(ctx, parsed.data);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'NOT_FOUND') return <NotInSchool />;
      throw error;
    }
    const [classOpts, manageable, todos] = await Promise.all([
      noteClassOptions(ctx),
      listBatches(ctx),
      studentActionItems(ctx, parsed.data),
    ]);
    const manageBatches: RosterBatch[] = manageable.map((b) => ({
      id: b.id,
      name: b.name,
      kind: b.kind,
      expectedSize: b.expectedSize,
      description: b.description,
    }));
    const tz = { timeZone: ctx.timeZone };
    const now = new Date();
    const s = p.student;
    const first = firstNameOf(s.name);
    const k = p.kpis;
    const attPct = k.attendance && k.attendance.total > 0 ? Math.round((k.attendance.attended / k.attendance.total) * 100) : null;

    const activity: TimelineItem[] = p.activity.map((a) => ({
      id: a.id,
      title: a.text,
      time: formatRelative(a.at, now),
      dateTime: a.at.toISOString(),
      tone: ACTIVITY_TONE[a.kind],
    }));

    const classRows = p.classes.map((c) => {
      const start = c.startsAt.getTime();
      const status: AttendanceStatus =
        c.status === 'recording' || c.status === 'bot_joining'
          ? 'in_progress'
          : c.status === 'scheduled' && start > now.getTime()
            ? 'upcoming'
            : toAttendance(c.attendance);
      return { id: c.id, title: c.title, when: formatDateTime(c.startsAt, tz), attendance: status, minutes: c.minutes };
    });

    const diff = p.byDifficulty;
    const diffTotal = diff ? diff.easy.total + diff.medium.total + diff.hard.total : 0;

    return (
      <Page>
        <div>
          <Button asChild variant="ghost" size="sm">
            <Link href="/teach/students" variant="plain">
              ← Students
            </Link>
          </Button>
        </div>

        <Card>
          <div className="flex flex-wrap items-start gap-4">
            <Avatar name={s.name} size="xl" decorative />
            <Stack gap="sm" className="min-w-0 flex-[1_1_260px]">
              <h1 className="text-h1">{s.name}</h1>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ink-2">
                <Link href={`mailto:${s.email}`} variant="muted" className="inline-flex items-center gap-1">
                  <Mail aria-hidden className="size-3.5" />
                  {s.email}
                </Link>
                {s.phone && (
                  <Link href={`tel:${s.phone}`} variant="muted" className="inline-flex items-center gap-1">
                    <Phone aria-hidden className="size-3.5" />
                    {s.phone}
                  </Link>
                )}
                <Tooltip
                  content={
                    s.userId
                      ? 'Can sign in to the student portal to see classes and work'
                      : 'Can’t sign in to the student portal yet'
                  }
                >
                  <span tabIndex={0} className="rounded-full focus-visible:focus-ring">
                    {s.userId ? (
                      <Badge tone="success">Has portal access</Badge>
                    ) : (
                      <Badge tone="neutral" variant="outline">
                        {s.invitedAt ? `Invited ${formatDate(s.invitedAt, tz)}` : 'Not invited'}
                      </Badge>
                    )}
                  </span>
                </Tooltip>
              </div>
              <RowBatches
                student={{ id: s.id, name: s.name }}
                batches={s.batches}
                allBatches={manageBatches}
                showAdd={false}
              />
            </Stack>
            <div className="flex flex-wrap gap-2 max-sm:w-full">
              {p.links.messaging && (
                <Button asChild variant="primary" iconLeft={<MessageSquare />}>
                  <Link href={p.links.messaging} variant="plain">
                    Message
                  </Link>
                </Button>
              )}
              <AddToBatchButton
                student={{ id: s.id, name: s.name }}
                inBatchIds={s.batches.map((b) => b.id)}
                allBatches={manageBatches}
              />
              {p.features.assignments && (
                <Button asChild iconLeft={<Send />}>
                  <Link href={`/teach/assignments/new?student=${s.id}`} variant="plain">
                    Share something
                  </Link>
                </Button>
              )}
              {!s.userId && s.batches.some((b) => manageBatches.some((m) => m.id === b.id)) && (
                <InviteStudentButton
                  student={{ id: s.id, name: s.name }}
                  invitedAt={s.invitedAt?.toISOString() ?? null}
                  label={s.invitedAt ? 'Send the invite again' : 'Invite to portal'}
                />
              )}
            </div>
          </div>
        </Card>

        {p.flag && p.flag.status !== 'resolved' && (
          <FlagAlert
            flagId={p.flag.id}
            status={p.flag.status}
            riskScore={p.flag.riskScore}
            reasons={p.flag.reasons}
            firstName={first}
            snoozedUntil={p.flag.snoozedUntil ? formatDate(p.flag.snoozedUntil, tz) : null}
          />
        )}

        <StatGrid>
          {p.features.attendance && (
            <Stat
              label="Attendance"
              icon={<CalendarCheck />}
              value={attPct === null ? '—' : `${attPct}%`}
              hint={k.attendance && k.attendance.total > 0 ? `${k.attendance.attended} of ${k.attendance.total} classes` : 'No classes held yet'}
            />
          )}
          {p.features.assignments && (
            <Stat
              label="Work done"
              icon={<ClipboardCheck />}
              value={`${k.work.done} / ${k.work.assigned}`}
              hint={
                k.work.overdue > 0 ? (
                  <span className="text-danger">{k.work.overdue} overdue</span>
                ) : (
                  'Nothing overdue'
                )
              }
            />
          )}
          <Stat
            label="Marks"
            icon={<Star />}
            info="Marks earned on all graded work, quizzes included, out of the marks possible so far."
            value={k.marks.pct === null ? '—' : `${k.marks.pct}%`}
            hint={k.marks.possible > 0 ? `${round(k.marks.earned)} of ${round(k.marks.possible)} marks so far` : 'Nothing marked yet'}
          />
          {p.features.quizzes && (
            <Stat
              label="Quiz average"
              icon={<BookOpenCheck />}
              info="Average score on quizzes only. Quizzes mark themselves when the student submits."
              value={k.quiz.avg === null ? '—' : `${k.quiz.avg}%`}
              hint={`${k.quiz.taken} quiz${k.quiz.taken === 1 ? '' : 'zes'} taken`}
            />
          )}
          {todos && (
            <Stat
              label="Action items"
              icon={<ListTodo />}
              info="To-dos from your shared class summaries that this student ticked off."
              value={todos.done}
              unit={`/ ${todos.total}`}
              hint={todos.total ? 'done' : 'None assigned'}
            />
          )}
        </StatGrid>

        <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
          <Stack gap="lg" className="min-w-0">
            {p.features.assignments && (
              <Card>
                <CardHeader title="Work and marks" description="Shared items and assignments" />
                <CardBody>
                  <WorkTable
                    firstName={first}
                    rows={p.workRows.map((w) => ({
                      id: w.id,
                      title: w.title,
                      kindLabel: 'Assignment',
                      classTitle: w.classTitle,
                      due: w.dueAt ? formatDateTime(w.dueAt, tz) : null,
                      status: w.status,
                      score: w.score,
                      marks: w.marks,
                      href: w.href,
                    }))}
                  />
                </CardBody>
              </Card>
            )}

            {p.features.quizzes && p.features.syllabus && (
              <Card>
                <CardHeader
                  title="Topic understanding"
                  description="From quiz answers · weakest first"
                  info="Share of quiz questions answered correctly on each topic, weakest first. Red is under 50%, amber under 75%."
                />
                <CardBody>
                  {p.topics.length === 0 ? (
                    <EmptyState size="compact" title={`This shows up once ${first} answers a quiz.`} />
                  ) : (
                    <Stack gap="sm">
                      {p.topics.map((t) => {
                        const pct = Math.round((t.right / Math.max(1, t.total)) * 100);
                        return (
                          <Meter
                            key={t.topicId}
                            label={t.name}
                            value={pct}
                            low={50}
                            high={75}
                            valueText={`${t.right}/${t.total} · ${pct}%`}
                          />
                        );
                      })}
                    </Stack>
                  )}
                </CardBody>
              </Card>
            )}

            {diff && diffTotal > 0 && (
              <Card>
                <CardHeader title="Score by difficulty" description="Quiz questions answered" />
                <CardBody>
                  <Stack gap="sm">
                    {(['easy', 'medium', 'hard'] as const)
                      .filter((lvl) => diff[lvl].total > 0)
                      .map((lvl) => {
                        const pct = Math.round((diff[lvl].right / diff[lvl].total) * 100);
                        return (
                          <div key={lvl} className="grid grid-cols-[96px_minmax(0,1fr)_auto] items-center gap-3">
                            <DifficultyBadge level={lvl} />
                            <Meter
                              label={`${lvl} questions`}
                              hideLabel
                              value={pct}
                              low={50}
                              high={75}
                              valueText={`${diff[lvl].right}/${diff[lvl].total} · ${pct}%`}
                            />
                            <span aria-hidden className="font-mono text-small text-ink-2 tabular">
                              {pct}% <span className="text-ink-3">· {diff[lvl].right}/{diff[lvl].total}</span>
                            </span>
                          </div>
                        );
                      })}
                  </Stack>
                </CardBody>
              </Card>
            )}

            {p.features.scheduling && (
              <Card>
                <CardHeader title="Classes" description={`${classRows.length} class${classRows.length === 1 ? '' : 'es'}`} />
                <CardBody>
                  <ClassesTable rows={classRows} firstName={first} attendanceOn={p.features.attendance} />
                </CardBody>
              </Card>
            )}
          </Stack>

          <Stack gap="lg" className="min-w-0 max-md:order-first md:sticky md:top-4">
            <NotesPanel
              studentId={s.id}
              firstName={first}
              classOptions={classOpts.map((c) => ({
                value: c.id,
                label: `${c.title} · ${formatDate(c.startsAt, tz)}`,
              }))}
              notes={p.notes.map(({ note, classTitle }) => ({
                id: note.id,
                text: note.text,
                pinned: note.pinned,
                when: formatDateTime(note.createdAt, tz),
                edited: note.editedAt !== null,
                classId: note.classId,
                classTitle,
              }))}
            />
            {todos && <ActionItemsCard data={todos} firstName={first} timeZone={ctx.timeZone} />}
            <Card>
              <CardHeader title="Recent activity" />
              <CardBody>
                {activity.length ? (
                  <Timeline items={activity} />
                ) : (
                  <EmptyState size="compact" icon={<Activity />} title="No activity yet." />
                )}
              </CardBody>
            </Card>
          </Stack>
        </div>
      </Page>
    );
  });
}

function toAttendance(v: string | null): AttendanceStatus {
  return v === 'present' || v === 'late' || v === 'absent' || v === 'excused' ? v : null;
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

function NotInSchool() {
  return (
    <Page>
      <EmptyState
        icon={<CircleCheck />}
        title="This student is not in your school."
        action={
          <Button asChild variant="primary">
            <Link href="/teach/students" variant="plain">
              Back to students
            </Link>
          </Button>
        }
      />
    </Page>
  );
}
