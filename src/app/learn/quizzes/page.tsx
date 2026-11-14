import { Clock, ListChecks, Timer } from 'lucide-react';
import type { Metadata } from 'next';
import NextLink from 'next/link';
import { Suspense } from 'react';
import {
  Badge,
  Button,
  Card,
  DifficultyBadge,
  EmptyState,
  Page,
  PageHeader,
  Section,
  SkeletonPage,
} from '@/components/ui';
import { formatDateTime } from '@/lib/dates';
import { studentPage } from '@/features/content_library/page-guards';
import { listStudentQuizzes, type StudentQuizRow } from '@/features/quizzes/server/attempts';

export const metadata: Metadata = { title: 'Quizzes' };

function isPast(d: Date): boolean {
  return d.getTime() < Date.now();
}

export default function StudentQuizzesPage() {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <StudentQuizzes />
    </Suspense>
  );
}

const SECTIONS: { state: StudentQuizRow['state']; title: string; description: string }[] = [
  {
    state: 'in_progress',
    title: 'In progress',
    description: 'Pick up where you left off. The timer keeps running.',
  },
  { state: 'todo', title: 'To do', description: 'Quizzes your teachers shared with you.' },
  { state: 'done', title: 'Done', description: 'Your results, and quizzes you can try again.' },
  { state: 'closed', title: 'Closed', description: 'These closed before you took them.' },
];

async function StudentQuizzes() {
  const guard = await studentPage('/learn/quizzes', ['content_library', 'quizzes']);
  if (!guard.ok) return guard.node;
  const rows = await listStudentQuizzes(guard.ctx);
  const tz = guard.ctx.timeZone;
  return (
    <Page>
      <PageHeader
        title="Quizzes"
        description="Timed quizzes from your teachers. Your answers save as you go."
      />
      {rows.length === 0 ? (
        <EmptyState
          icon={<ListChecks aria-hidden />}
          title="No quizzes yet"
          description="When your teacher shares a quiz with your batch, it shows up here."
        />
      ) : (
        SECTIONS.map((s) => {
          const list = rows.filter((r) => r.state === s.state);
          if (!list.length) return null;
          return (
            <Section key={s.state} title={`${s.title} · ${list.length}`} description={s.description}>
              <ul className="grid gap-3 md:grid-cols-2">
                {list.map((r) => (
                  <li key={r.itemId}>
                    <QuizCard row={r} timeZone={tz} />
                  </li>
                ))}
              </ul>
            </Section>
          );
        })
      )}
    </Page>
  );
}

function QuizCard({ row: r, timeZone }: { row: StudentQuizRow; timeZone: string }) {
  const resultHref = r.lastAttemptId ? `/learn/quizzes/${r.itemId}/results/${r.lastAttemptId}` : null;
  const open = !r.dueAt || !isPast(r.dueAt);
  const attemptsLeft = r.attemptsAllowed === 0 ? null : Math.max(0, r.attemptsAllowed - r.attemptsUsed);
  return (
    <Card padding="sm" className="grid h-full gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="info" icon={<ListChecks aria-hidden className="size-3.5" />}>
          Quiz
        </Badge>
        {r.difficulty ? <DifficultyBadge level={r.difficulty} /> : null}
        <span className="grow" />
        {r.state === 'done' && r.bestPercent !== null ? (
          <Badge tone="success">Best {r.bestPercent}%</Badge>
        ) : null}
        {r.state === 'in_progress' ? (
          <Badge tone="warning" dot="pulse">
            In progress
          </Badge>
        ) : null}
        {r.state === 'closed' ? <Badge tone="neutral">Closed</Badge> : null}
      </div>
      <NextLink
        href={`/learn/quizzes/${r.itemId}`}
        className="text-h4 text-ink hover:underline focus-visible:focus-ring"
      >
        {r.title}
      </NextLink>
      <p className="flex flex-wrap gap-x-3 gap-y-1 text-small text-ink-2">
        <span>
          {r.questionCount} question{r.questionCount === 1 ? '' : 's'} · {r.totalMarks} marks
        </span>
        <span className="inline-flex items-center gap-1">
          <Timer aria-hidden className="size-3.5" /> {r.timeLabel}
        </span>
        <span>From {r.teacherName}</span>
      </p>
      {r.dueAt ? (
        <p className="inline-flex items-center gap-1 text-small text-ink-2">
          <Clock aria-hidden className="size-3.5" />
          {r.state === 'closed' ? 'Closed ' : 'Closes '}
          {formatDateTime(r.dueAt, { timeZone })}
        </p>
      ) : null}
      {r.state === 'done' && attemptsLeft !== null ? (
        <p className="text-caption text-ink-3">
          {attemptsLeft > 0
            ? `${attemptsLeft} attempt${attemptsLeft === 1 ? '' : 's'} left · your best score counts`
            : 'No attempts left'}
        </p>
      ) : null}
      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        {r.state === 'in_progress' && r.inProgressAttemptId ? (
          <Button asChild size="sm" variant="primary">
            <NextLink href={`/learn/quizzes/${r.itemId}/take/${r.inProgressAttemptId}`}>Resume quiz</NextLink>
          </Button>
        ) : null}
        {r.state === 'todo' ? (
          <Button asChild size="sm" variant="primary">
            <NextLink href={`/learn/quizzes/${r.itemId}`}>Open quiz</NextLink>
          </Button>
        ) : null}
        {resultHref && r.state !== 'in_progress' ? (
          <Button asChild size="sm">
            <NextLink href={resultHref}>See results</NextLink>
          </Button>
        ) : null}
        {r.state === 'done' && open && (attemptsLeft === null || attemptsLeft > 0) ? (
          <Button asChild size="sm" variant="ghost">
            <NextLink href={`/learn/quizzes/${r.itemId}`}>Try again</NextLink>
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
