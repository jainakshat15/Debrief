import 'server-only';
import { CalendarPlus, ChevronRight, MessageCircle } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Cluster,
  EmptyState,
  InfoTip,
  Link,
  List,
  ListItem,
  ProgressBar,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui';
import { getTeacherContext, type TeacherContext } from '@/lib/context';
import { formatDate, formatRelative, formatTime, startOfDayInZone, toDateKey, addDays } from '@/lib/dates';
import { isEnabled } from '@/lib/features';
import type { DashboardWidgetProps } from '@/lib/features/types';
import {
  batchStats,
  classesToReview,
  syllabusCoverage,
  upcomingClasses,
  waitingForReply,
  weakTopics,
} from '../server/dashboard';

/** The viewer's teacher context when it matches the widget props (else null: render nothing). */
export async function contextFor(props: DashboardWidgetProps): Promise<TeacherContext | null> {
  const ctx = await getTeacherContext();
  if (ctx.orgId !== props.orgId || ctx.userId !== props.teacherId) return null;
  return isEnabled(ctx, 'dashboard') ? ctx : null;
}

function dayLabel(at: Date, ctx: TeacherContext, now: Date): string {
  const key = toDateKey(at, ctx.timeZone);
  if (key === toDateKey(now, ctx.timeZone)) return 'Today';
  if (key === toDateKey(addDays(now, 1), ctx.timeZone)) return 'Tomorrow';
  if (key === toDateKey(addDays(now, -1), ctx.timeZone)) return 'Yesterday';
  return formatDate(at, { timeZone: ctx.timeZone }).replace(/ \d{4}$/, '');
}

const ago = (at: Date, now: Date) => formatRelative(at, now);

// ---------------------------------------------------------------- Today & upcoming

type Upcoming = NonNullable<Awaited<ReturnType<typeof upcomingClasses>>>[number];

function classAction(c: Upcoming, isNext: boolean, now: Date) {
  const href = `/teach/classes/${c.id}`;
  const startsSoon = c.startsAt.getTime() - now.getTime() < 30 * 60_000;
  if (c.status === 'recording' || c.status === 'bot_joining')
    return (
      <Button asChild size="sm" variant="primary">
        <Link href={href} variant="plain">
          Open live class
        </Link>
      </Button>
    );
  if (c.status === 'needs_review')
    return (
      <Button asChild size="sm" variant="primary">
        <Link href={href} variant="plain">
          Review class
        </Link>
      </Button>
    );
  if (c.status === 'ready')
    return (
      <Button asChild size="sm">
        <Link href={href} variant="plain">
          View summary
        </Link>
      </Button>
    );
  return (
    <Cluster gap="sm">
      {c.meetingUrl && (isNext || startsSoon) ? (
        <Button asChild size="sm">
          <Link href={c.meetingUrl} variant="plain" hideExternalIcon>
            Join link
          </Link>
        </Button>
      ) : null}
      <Button asChild size="sm" variant={isNext || startsSoon ? 'primary' : 'secondary'}>
        <Link href={href} variant="plain">
          {isNext || startsSoon ? 'Start class' : 'Open'}
        </Link>
      </Button>
    </Cluster>
  );
}

function ClassRow({ c, ctx, now, isNext }: { c: Upcoming; ctx: TeacherContext; now: Date; isNext: boolean }) {
  const where = c.subject && c.chapter ? `${c.subject} › ${c.chapter}` : 'No chapter set';
  const who = c.invites ? `${c.invites.accepted} of ${c.invites.total} accepted` : null;
  return (
    <ListItem
      leading={
        <div className="grid w-20 shrink-0 gap-0.5 text-small">
          <span className="text-ink-2">{dayLabel(c.startsAt, ctx, now)}</span>
          <span className="font-mono tabular text-ink">{formatTime(c.startsAt, { timeZone: ctx.timeZone })}</span>
          <span className="text-caption text-ink-3">{c.durationMin} min</span>
        </div>
      }
      title={
        <span className="grid gap-1">
          <Cluster gap="xs">
            {c.batches.map((b) => (
              <Badge key={b.id} tone="accent" size="sm">
                {b.name}
              </Badge>
            ))}
            {c.status !== 'scheduled' ? (
              <Badge tone={c.status === 'needs_review' ? 'warning' : 'neutral'} size="sm">
                {c.status === 'needs_review' ? 'Needs review' : c.status === 'ready' ? 'Ready' : c.status.replace('_', ' ')}
              </Badge>
            ) : null}
          </Cluster>
          <span className="font-semibold">{c.title}</span>
        </span>
      }
      description={[where, who, ago(c.startsAt, now)].filter(Boolean).join(' · ')}
      trailing={classAction(c, isNext, now)}
    />
  );
}

export async function TodayPanel({ ctx }: { ctx: TeacherContext }) {
  const rows = await upcomingClasses(ctx);
  if (rows === null) return null;
  const now = new Date();
  const todayKey = toDateKey(now, ctx.timeZone);
  const today = rows.filter((r) => toDateKey(r.startsAt, ctx.timeZone) === todayKey);
  const later = rows.filter((r) => r.startsAt.getTime() >= addDays(startOfDayInZone(now, ctx.timeZone), 1).getTime());
  const nextId = rows.find((r) => r.status === 'scheduled' && r.startsAt.getTime() > now.getTime() - 30 * 60_000)?.id;
  return (
    <Card id="dash-today">
      <CardHeader
        title="Today & upcoming"
        description="Who, what and when for the next seven days."
        actions={
          <Button asChild size="sm" variant="ghost" iconRight={<ChevronRight aria-hidden />}>
            <Link href="/teach/calendar" variant="plain">
              Full calendar
            </Link>
          </Button>
        }
      />
      <CardBody className="grid gap-3">
        <p className="eyebrow">Today</p>
        {today.length ? (
          <List>
            {today.map((c) => (
              <ClassRow key={c.id} c={c} ctx={ctx} now={now} isNext={c.id === nextId} />
            ))}
          </List>
        ) : (
          <p className="text-small text-ink-3">No classes today.</p>
        )}
        {later.length ? (
          <>
            <p className="eyebrow mt-2">Next 7 days</p>
            <List>
              {later.slice(0, 4).map((c) => (
                <ClassRow key={c.id} c={c} ctx={ctx} now={now} isNext={c.id === nextId} />
              ))}
            </List>
            {later.length > 4 ? (
              <Button asChild size="sm" variant="ghost">
                <Link href="/teach/calendar" variant="plain">
                  {later.length - 4} more in the calendar
                </Link>
              </Button>
            ) : null}
          </>
        ) : !today.length ? (
          <EmptyState
            size="compact"
            icon={<CalendarPlus aria-hidden />}
            title="Nothing scheduled this week."
            action={
              <Button asChild variant="primary" size="sm">
                <Link href="/teach/classes?new=1" variant="plain">
                  Schedule a class
                </Link>
              </Button>
            }
          />
        ) : null}
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------- Classes to review

export async function ClassesToReviewPanel({ ctx }: { ctx: TeacherContext }) {
  const rows = await classesToReview(ctx);
  if (!rows?.length) return null;
  const now = new Date();
  return (
    <Card id="dash-setup">
      <CardHeader
        title="Classes to review"
        description="Processed by AI. Answer a few quick questions before Debrief writes the summary. Students see nothing yet."
        actions={<Badge tone="warning">{rows.length}</Badge>}
      />
      <CardBody>
        <List>
          {rows.map((c) => (
            <ListItem
              key={c.id}
              title={
                <span className="grid gap-1">
                  <Cluster gap="xs">
                    {c.batchNames.map((b) => (
                      <Badge key={b} tone="accent" size="sm">
                        {b}
                      </Badge>
                    ))}
                  </Cluster>
                  <span className="font-semibold">{c.title}</span>
                </span>
              }
              description={`${dayLabel(c.startsAt, ctx, now)} · ${c.topicCount} topic${c.topicCount === 1 ? '' : 's'} found`}
              trailing={
                <Button asChild size="sm" variant="primary">
                  <Link href={`/teach/classes/${c.id}`} variant="plain">
                    Review class
                  </Link>
                </Button>
              }
            />
          ))}
        </List>
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------- Waiting for your reply

export async function WaitingForReplyPanel({ ctx }: { ctx: TeacherContext }) {
  const data = await waitingForReply(ctx);
  if (data === null) return null;
  const now = new Date();
  const items = [...data.chats, ...data.questions].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 5);
  return (
    <Card id="dash-unanswered">
      <CardHeader
        title="Waiting for your reply"
        description="Questions and messages from students."
        actions={
          <Button asChild size="sm" variant="ghost" iconRight={<ChevronRight aria-hidden />}>
            <Link href="/teach/messages" variant="plain">
              Messages
            </Link>
          </Button>
        }
      />
      <CardBody>
        {items.length ? (
          <List>
            {items.map((i) => (
              <ListItem
                key={`${i.kind}-${i.id}`}
                title={
                  <Cluster gap="xs">
                    <span className="font-semibold">{i.name}</span>
                    {i.kind === 'chat' ? (
                      <Badge tone="info" size="sm">
                        {i.unread} new
                      </Badge>
                    ) : (
                      <Badge tone="neutral" size="sm" title="Asked in the class Q&A, where everyone in the class can see it">
                        Class Q&A
                      </Badge>
                    )}
                  </Cluster>
                }
                description={i.text.length > 90 ? `${i.text.slice(0, 89)}…` : i.text}
                meta={[ago(i.at, now), i.context].filter(Boolean).join(' · ')}
                trailing={
                  <Button asChild size="sm">
                    <Link href={i.href} variant="plain">
                      Reply
                    </Link>
                  </Button>
                }
              />
            ))}
          </List>
        ) : (
          <EmptyState size="compact" icon={<MessageCircle aria-hidden />} title="No questions waiting." />
        )}
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------- How your batches are doing

function Bar({ label, value }: { label: string; value: number | null }) {
  if (value === null) return <span className="text-ink-3">—</span>;
  return (
    <ProgressBar
      label={label}
      hideLabel
      value={value}
      showValue
      size="sm"
      tone={value < 60 ? 'warning' : 'accent'}
      className="min-w-24"
    />
  );
}

export async function BatchesPanel({ ctx }: { ctx: TeacherContext }) {
  const rows = await batchStats(ctx);
  const showWork = isEnabled(ctx, 'assignments');
  const showScore = isEnabled(ctx, 'assignments') || isEnabled(ctx, 'quizzes');
  const showAtt = isEnabled(ctx, 'attendance');
  return (
    <Card id="dash-batches">
      <CardHeader
        title="How your batches are doing"
        description="From classes, shared work and quizzes so far."
        titleAs="h2"
      />
      <CardBody>
        {rows.length ? (
          <TableContainer stickyFirstColumn>
            <Table className="min-w-[560px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Batch</TableHead>
                  {showWork ? (
                    <TableHead>
                      <span className="inline-flex items-center gap-1">
                        Work done
                        <InfoTip label="Work done">
                          Share of work given to this batch that students finished or handed in, across your classes.
                        </InfoTip>
                      </span>
                    </TableHead>
                  ) : null}
                  {showScore ? (
                    <TableHead>
                      <span className="inline-flex items-center gap-1">
                        Average score
                        <InfoTip label="Average score">
                          Average mark on quizzes and graded work, as a percentage. Work not yet graded is left out.
                        </InfoTip>
                      </span>
                    </TableHead>
                  ) : null}
                  {showAtt ? (
                    <TableHead>
                      <span className="inline-flex items-center gap-1">
                        Attendance
                        <InfoTip label="Attendance">
                          Share of students who came to your recorded classes, on time or late. Excused absences are left
                          out.
                        </InfoTip>
                      </span>
                    </TableHead>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell>
                      <span className="grid gap-0.5">
                        <span className="font-semibold">{b.name}</span>
                        <span className="text-caption text-ink-3">
                          {b.students} student{b.students === 1 ? '' : 's'}
                          {b.fallingBehind ? (
                            <span className="text-warning"> · {b.fallingBehind} falling behind</span>
                          ) : null}
                        </span>
                      </span>
                    </TableCell>
                    {showWork ? (
                      <TableCell>
                        <Bar label={`Work done in ${b.name}`} value={b.workDone} />
                      </TableCell>
                    ) : null}
                    {showScore ? (
                      <TableCell>
                        <Bar label={`Average score in ${b.name}`} value={b.avgScore} />
                      </TableCell>
                    ) : null}
                    {showAtt ? (
                      <TableCell>
                        <Bar label={`Attendance in ${b.name}`} value={b.attendance} />
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        ) : (
          <EmptyState size="compact" title="Batch numbers appear after your first shared class." />
        )}
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------- Topics students struggle with

export async function WeakTopicsPanel({ ctx }: { ctx: TeacherContext }) {
  const rows = await weakTopics(ctx);
  if (rows === null) return null;
  const groups = new Map<string, typeof rows>();
  for (const r of rows.slice(0, 12)) groups.set(r.group, [...(groups.get(r.group) ?? []), r]);
  const canMake = isEnabled(ctx, 'ai_content');
  return (
    <Card id="dash-topics">
      <CardHeader
        title="Topics students struggle with"
        info="Needs practice: students’ answers and questions in class showed confusion. Partly understood: some students got it, some didn’t."
        description="Flagged by AI from what students said and asked in class."
      />
      <CardBody className="grid gap-3">
        {rows.length ? (
          [...groups.entries()].map(([group, list]) => (
            <div key={group} className="grid gap-1">
              <p className="eyebrow">{group}</p>
              <List>
                {list.map((t) => (
                  <ListItem
                    key={t.key}
                    title={t.name}
                    description={
                      <Badge tone={t.weak ? 'danger' : 'warning'} size="sm">
                        {t.weak ? 'Needs practice' : 'Partly understood'}
                        {t.classes > 1 ? ` in ${t.classes} classes` : ''}
                      </Badge>
                    }
                    trailing={
                      canMake && t.topicId ? (
                        <Button asChild size="sm">
                          <Link href={`/teach/library?make=practice&topic=${t.topicId}`} variant="plain">
                            Make practice
                          </Link>
                        </Button>
                      ) : undefined
                    }
                  />
                ))}
              </List>
            </div>
          ))
        ) : (
          <EmptyState size="compact" title="No weak topics flagged." />
        )}
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------- Syllabus covered

const COVERAGE: Record<string, { label: string; className: string }> = {
  good: { label: 'Taught', className: 'bg-success' },
  taught: { label: 'Taught', className: 'bg-success' },
  mixed: { label: 'Partly understood', className: 'bg-warning' },
  weak: { label: 'Needs practice', className: 'bg-danger' },
  planned: { label: 'Planned', className: 'bg-accent-soft border border-accent' },
  not_yet: { label: 'Not yet', className: 'bg-surface-2 border border-line' },
};

export async function SyllabusPanel({ ctx }: { ctx: TeacherContext }) {
  const subjects = await syllabusCoverage(ctx);
  if (subjects === null) return null;
  return (
    <Card id="dash-coverage">
      <CardHeader
        title="Syllabus covered"
        info="Each block is one topic in your syllabus. It counts as taught once the AI finds it in a recorded class; the colour shows how well students understood it."
        description="Topics taught in recorded classes, per chapter."
      />
      <CardBody className="grid gap-4">
        {subjects.length ? (
          <>
            {subjects.map((s) => (
              <div key={s.id} className="grid gap-2">
                <Cluster justify="between">
                  <span className="font-semibold">{s.name}</span>
                  <span className="font-mono text-small text-ink-2">
                    {s.covered}/{s.total} topics · {s.total ? Math.round((s.covered / s.total) * 100) : 0}%
                  </span>
                </Cluster>
                {s.chapters.map((c) => (
                  <div key={c.id} className="grid gap-1">
                    <span className="text-caption text-ink-3">{c.name}</span>
                    <ul className="flex flex-wrap gap-1" aria-label={`Topics in ${c.name}`}>
                      {c.topics.map((t) => {
                        const look = COVERAGE[t.state] ?? COVERAGE.not_yet!;
                        return (
                          <li
                            key={t.id}
                            title={`${t.name}: ${look.label}`}
                            className={`h-4 w-6 rounded-xs ${look.className}`}
                          >
                            <span className="sr-only">
                              {t.name}: {look.label}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            ))}
            <Cluster gap="sm" aria-label="Legend">
              {['taught', 'mixed', 'weak', 'planned', 'not_yet'].map((k) => (
                <span key={k} className="inline-flex items-center gap-1 text-caption text-ink-2">
                  <span aria-hidden className={`inline-block h-3 w-4 rounded-xs ${COVERAGE[k]?.className ?? ''}`} />
                  {COVERAGE[k]?.label}
                </span>
              ))}
            </Cluster>
          </>
        ) : (
          <EmptyState size="compact" title="Add subjects and chapters to track coverage." />
        )}
      </CardBody>
    </Card>
  );
}
