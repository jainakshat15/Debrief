import 'server-only';
import { cache } from 'react';
import Link from 'next/link';
import {
  Award,
  BookOpen,
  Check,
  ChevronRight,
  ClipboardList,
  Clock,
  FileText,
  ListChecks,
  MessageSquareQuote,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  List,
  ListItem,
  ProgressBar,
  type Tone,
} from '@/components/ui';
import { CONTENT_TYPE_META } from '@/features/content_library';
import { getStudentSummary } from '@/features/summaries';
import type { StudentContext } from '@/lib/context';
import { formatDate, formatDateTime } from '@/lib/dates';
import { studentFeaturesFor } from '@/lib/features/engine';
import { logger } from '@/lib/logger';
import { classProgress } from '../server/class-progress';
import type { ClassWorkItem, ClassWorkState } from '../server/class-work';
import { SummaryReadButton } from './summary-read-button';
import { TodoCheck } from './todo-check';

/**
 * The student's class page Overview tab (prototype `participant.html#overview`): "Shared with you" (everything the
 * teacher shared for this class with the student's state and "x of y done") and "Class at a glance" (the reviewed
 * summary's tl;dr, the teacher's note, prep for next time). Rendered by scheduling's Overview tab; every part is
 * gated per the class teacher's student-side features (and the portal) and disappears when they are off.
 */

interface ClassRef {
  classId: string;
  orgId: string;
  teacherId: string;
}

const sideOf = cache((teacherId: string, orgId: string) => studentFeaturesFor({ teacherId, orgId }));

const loadWork = cache(async (ctx: StudentContext, classId: string, orgId: string, teacherId: string) => {
  const side = await sideOf(teacherId, orgId);
  if (!side.portal) return null;
  const kinds = ['assignments', 'quizzes', 'content_library'] as const;
  if (!kinds.some((k) => side.features.has(k))) return null;
  return (await classProgress(ctx, classId, orgId, teacherId))?.work ?? null;
});

const STATE: Record<ClassWorkState, { label: string; tone: Tone }> = {
  done: { label: 'Done', tone: 'success' },
  graded: { label: 'Marked', tone: 'success' },
  submitted: { label: 'Submitted', tone: 'warning' },
  todo: { label: 'To do', tone: 'neutral' },
  overdue: { label: 'Overdue', tone: 'danger' },
  redo: { label: 'Redo', tone: 'danger' },
  in_progress: { label: 'In progress', tone: 'warning' },
  opened: { label: 'Opened', tone: 'info' },
  new: { label: 'New', tone: 'neutral' },
  closed: { label: 'Closed', tone: 'neutral' },
};

function kindLabel(w: ClassWorkItem): string {
  if (w.kind === 'assignment') return 'Assignment';
  if (w.kind === 'quiz') return 'Quiz';
  return (
    (w.contentType && CONTENT_TYPE_META[w.contentType as keyof typeof CONTENT_TYPE_META]?.label) ||
    'Study material'
  );
}

function KindIcon({ kind }: { kind: ClassWorkItem['kind'] }) {
  const Icon = kind === 'assignment' ? ClipboardList : kind === 'quiz' ? ListChecks : BookOpen;
  return (
    <span aria-hidden className="grid size-8.5 place-items-center rounded-sm bg-surface-2 text-ink-2">
      <Icon className="size-4" />
    </span>
  );
}

function marksLabel(w: ClassWorkItem): string | null {
  if (w.score?.kind === 'marks' && w.marks !== null) return `${w.score.value} / ${w.marks} marks`;
  if (w.score?.kind === 'percent') return `Best ${Math.round(w.score.value)}%`;
  if (w.marks !== null) return `${w.marks} marks`;
  return w.kind === 'content' ? null : 'No marks';
}

const SHARED_FEATURES = ['assignments', 'quizzes', 'content_library', 'summaries'] as const;

/**
 * "Shared with you": the class's assignments, quizzes and study material for this student (soonest deadline first),
 * then the class summary (read or not) and the student's to-dos for this class with a tick box. The bar counts all
 * of them — "n of m done in this class" (see server/class-progress.ts).
 */
export async function ClassSharedWithYou({ ctx, c }: { ctx: StudentContext; c: ClassRef }) {
  const side = await sideOf(c.teacherId, c.orgId);
  if (!side.portal || !SHARED_FEATURES.some((k) => side.features.has(k))) return null;
  const progress = await classProgress(ctx, c.classId, c.orgId, c.teacherId);
  if (progress === null) return null;
  const { work: items, summary, todos, done, total } = progress;
  return (
    <Card data-block="student_portal.class-shared">
      <CardHeader
        title="Shared with you"
        info="Assignments, quizzes, study material, the class summary and your to-dos for this class, soonest deadline first. Done means handed in, taken, opened, read or ticked off."
        actions={
          total > 0 ? (
            <span className="text-small text-ink-3">
              {total} {total === 1 ? 'item' : 'items'} · sorted by deadline
            </span>
          ) : undefined
        }
      />
      {total === 0 ? (
        <EmptyState
          size="compact"
          icon={<BookOpen />}
          title="Nothing shared for this class yet"
          description="Work and study material your teacher shares for this class show up here with their deadlines."
        />
      ) : (
        <CardBody>
          <ProgressBar
            label={`${done} of ${total} done in this class`}
            value={done}
            max={total}
            tone={done === total ? 'success' : 'accent'}
            size="sm"
          />
          {items.length > 0 && (
          <List aria-label="Shared with you">
            {items.map((w) => {
              const state = STATE[w.state];
              const marks = marksLabel(w);
              const late = w.late;
              return (
                <ListItem
                  key={`${w.kind}-${w.id}`}
                  href={w.href}
                  leading={<KindIcon kind={w.kind} />}
                  title={w.title}
                  description={`${kindLabel(w)} · ${w.teacherName}`}
                  meta={
                    <span className="mt-1 flex flex-wrap gap-1.5">
                      <Badge tone={late ? 'danger' : 'neutral'} icon={<Clock aria-hidden />}>
                        {w.dueAt
                          ? `Due ${formatDateTime(w.dueAt, { timeZone: ctx.timeZone })}`
                          : 'No deadline'}
                      </Badge>
                      {marks && (
                        <Badge
                          tone={w.score ? 'success' : w.marks !== null ? 'info' : 'neutral'}
                          icon={<Award aria-hidden />}
                        >
                          {marks}
                        </Badge>
                      )}
                    </span>
                  }
                  trailing={
                    <Badge tone={state.tone} icon={w.done ? <Check aria-hidden /> : undefined}>
                      {state.label}
                    </Badge>
                  }
                />
              );
            })}
          </List>
          )}
          {summary && (
            <div
              data-block="student_portal.class-summary-read"
              className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-line p-3"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span aria-hidden className="grid size-8.5 shrink-0 place-items-center rounded-sm bg-surface-2 text-ink-2">
                  <FileText className="size-4" />
                </span>
                <span className="grid min-w-0">
                  <Link href={`/learn/classes/${c.classId}?tab=summary`} className="font-semibold text-ink hover:underline">
                    Class summary
                  </Link>
                  <span className="text-small text-ink-3">
                    {summary.read ? 'You read it' : 'Read it, then mark it as read'}
                  </span>
                </span>
              </span>
              <SummaryReadButton classId={c.classId} read={summary.read} />
            </div>
          )}
          {todos.length > 0 && (
            <div className="grid gap-2" data-block="student_portal.class-todos">
              <p className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-small font-semibold text-ink">Your to-dos</span>
                <span className="text-small text-ink-3">
                  {todos.filter((t) => t.done).length} of {todos.length} ticked off
                </span>
              </p>
              {todos.map((t) => (
                <TodoCheck
                  key={t.id}
                  id={t.id}
                  text={t.text}
                  done={t.done}
                  description={t.dueAt ? `Suggested by ${formatDate(t.dueAt, { timeZone: ctx.timeZone })}` : undefined}
                />
              ))}
            </div>
          )}
        </CardBody>
      )}
    </Card>
  );
}

/** Header meter on the student class page: "n of m done in this class" (prototype `progressMeter`). */
export async function ClassProgressMeter({ ctx, c }: { ctx: StudentContext; c: ClassRef }) {
  const progress = await classProgress(ctx, c.classId, c.orgId, c.teacherId);
  if (!progress || progress.total === 0) return null;
  return (
    <div className="grid min-w-[220px] gap-1.5 max-sm:w-full" data-block="student_portal.class-progress">
      <ProgressBar
        label={`${progress.done} of ${progress.total} done in this class`}
        value={progress.done}
        max={progress.total}
        tone={progress.done === progress.total ? 'success' : 'accent'}
        size="sm"
      />
    </div>
  );
}

/** "n/m done" with a bar, for a student's class card (home "Your classes", /learn/classes). */
export async function ClassDoneBar({ ctx, c }: { ctx: StudentContext; c: ClassRef }) {
  const progress = await classProgress(ctx, c.classId, c.orgId, c.teacherId);
  if (!progress || progress.total === 0) return null;
  return (
    <div data-block="student_portal.class-done">
      <ProgressBar
        label="Done in this class"
        showValue
        valueText={`${progress.done}/${progress.total} done`}
        value={progress.done}
        max={progress.total}
        tone={progress.done === progress.total ? 'success' : 'accent'}
        size="sm"
      />
    </div>
  );
}

/**
 * Right column of the Overview tab: "Class at a glance" (summary tl;dr + topics, with "Open summary"), "From <teacher>"
 * (the latest note the teacher attached when sharing something for this class) and "Before the next class".
 */
export async function ClassGlance({
  ctx,
  c,
  teacherName,
  summaryHref,
}: {
  ctx: StudentContext;
  c: ClassRef;
  teacherName: string;
  summaryHref: string;
}) {
  const side = await sideOf(c.teacherId, c.orgId);
  if (!side.portal) return null;
  const [summary, work] = await Promise.all([
    side.features.has('summaries')
      ? getStudentSummary(ctx, c.classId).catch((err: unknown) => {
          logger.warn({ err, classId: c.classId }, 'class overview: summary unavailable');
          return null;
        })
      : Promise.resolve(null),
    loadWork(ctx, c.classId, c.orgId, c.teacherId),
  ]);
  const ready = summary?.status === 'ready' ? summary : null;
  const noteFrom = work?.find((w) => w.message) ?? null;
  const note = noteFrom?.message ?? null;
  const first = teacherName.trim().split(/\s+/)[0] ?? teacherName;
  if (!ready && !note) return null;
  return (
    <>
      {ready && (ready.tldr || ready.topics.length > 0) && (
        <Card data-block="student_portal.class-glance">
          <CardHeader
            title="Class at a glance"
            info="The short version of the class summary your teacher reviewed and shared. Open the summary for each topic, the recording and the transcript."
          />
          <CardBody>
            {ready.tldr && <p className="text-body text-ink-2">{ready.tldr}</p>}
            {ready.topics.length > 0 && (
              <p className="text-small text-ink-3">
                {ready.topics.length} {ready.topics.length === 1 ? 'topic' : 'topics'} covered
              </p>
            )}
            <div>
              <Button asChild variant="secondary" size="sm" iconRight={<ChevronRight aria-hidden />}>
                <Link href={summaryHref}>Open summary</Link>
              </Button>
            </div>
          </CardBody>
        </Card>
      )}
      {note && noteFrom && (
        <Card data-block="student_portal.class-note">
          <CardHeader title={`From ${first}`} />
          <CardBody>
            <figure className="grid gap-1 rounded-sm bg-surface-2 p-3.5">
              <blockquote className="flex gap-2 text-body text-ink">
                <MessageSquareQuote aria-hidden className="mt-1 size-4 shrink-0 text-ink-3" />
                <span>“{note}”</span>
              </blockquote>
              <figcaption className="text-small text-ink-3">{noteFrom.title}</figcaption>
            </figure>
          </CardBody>
        </Card>
      )}
      {ready && ready.followUps.length > 0 && (
        <Card data-block="student_portal.class-next">
          <CardHeader
            title="Before the next class"
            info="What your teacher asked you to read, practise or bring next time."
          />
          <CardBody>
            <ul className="grid list-disc gap-1.5 ps-5 text-body text-ink-2 marker:text-accent">
              {ready.followUps.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
    </>
  );
}
