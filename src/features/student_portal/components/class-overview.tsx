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
import { formatDateTime } from '@/lib/dates';
import { studentFeaturesFor } from '@/lib/features/engine';
import { logger } from '@/lib/logger';
import { classWork, type ClassWorkItem, type ClassWorkState } from '../server/class-work';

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
  return classWork(ctx, { classId, orgId, features: side.features });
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

/** "Shared with you": the class's assignments, quizzes and study material for this student, soonest deadline first. */
export async function ClassSharedWithYou({ ctx, c }: { ctx: StudentContext; c: ClassRef }) {
  const items = await loadWork(ctx, c.classId, c.orgId, c.teacherId);
  if (items === null) return null;
  const done = items.filter((i) => i.done).length;
  return (
    <Card data-block="student_portal.class-shared">
      <CardHeader
        title="Shared with you"
        info="Assignments, quizzes and study material your teacher shared for this class, soonest deadline first. Done means handed in, taken or marked as done."
        actions={
          items.length > 0 ? (
            <span className="text-small text-ink-3">
              {items.length} {items.length === 1 ? 'item' : 'items'} · sorted by deadline
            </span>
          ) : undefined
        }
      />
      {items.length === 0 ? (
        <EmptyState
          size="compact"
          icon={<BookOpen />}
          title="Nothing shared for this class yet"
          description="Work and study material your teacher shares for this class show up here with their deadlines."
        />
      ) : (
        <CardBody>
          <ProgressBar
            label={`${done} of ${items.length} done in this class`}
            value={done}
            max={items.length}
            tone={done === items.length ? 'success' : 'accent'}
            size="sm"
          />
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
        </CardBody>
      )}
    </Card>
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
