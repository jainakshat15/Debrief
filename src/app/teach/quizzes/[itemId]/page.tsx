import { Award, ClipboardCheck, Pencil, Send, Target, Users } from 'lucide-react';
import type { Metadata } from 'next';
import NextLink from 'next/link';
import { Suspense } from 'react';
import {
  Badge,
  BarChart,
  Button,
  Card,
  CardBody,
  CardHeader,
  DifficultyBadge,
  DifficultyMix,
  EmptyState,
  Grid,
  Page,
  PageHeader,
  SkeletonPage,
  Stat,
  StatGrid,
  StatusBadge,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui';
import { formatDateTime, formatSeconds } from '@/lib/dates';
import { loadOr, teacherPage } from '@/features/content_library/page-guards';
import { ScoreByDifficulty } from '@/features/difficulty/ui';
import { QuizCloseButton } from '@/features/quizzes/components/quiz-close-button';
import { getQuizResults } from '@/features/quizzes/server/results';

export const metadata: Metadata = { title: 'Quiz results' };

export default function QuizResultsPage({ params }: PageProps<'/teach/quizzes/[itemId]'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <QuizResults params={params} />
    </Suspense>
  );
}

const KIND_SHORT: Record<string, string> = {
  single: 'One answer',
  multi: 'Several answers',
  true_false: 'True / false',
  short: 'Short answer',
  numeric: 'Number',
  long: 'Long answer',
};

const STATUS_LABEL: Record<string, string> = {
  in_progress: 'Taking it now',
  submitted: 'Submitted',
  auto_submitted: 'Time ran out',
};

async function QuizResults({ params }: { params: PageProps<'/teach/quizzes/[itemId]'>['params'] }) {
  const { itemId } = await params;
  const guard = await teacherPage(`/teach/quizzes/${itemId}`, ['content_library', 'quizzes']);
  if (!guard.ok) return guard.node;
  const { ctx } = guard;
  const loaded = await loadOr(() => getQuizResults(ctx, itemId), 'teacher');
  if (!loaded.ok) return loaded.node;
  const r = loaded.data;
  const tz = { timeZone: ctx.timeZone };
  const notStarted = Math.max(0, r.audience - r.submitted - r.inProgress);

  return (
    <Page>
      <PageHeader
        backHref="/teach/quizzes"
        backLabel="Quizzes"
        title={r.title}
        meta={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge
              status={
                r.status === 'draft' ? 'draft' : r.closedAt ? 'closed' : r.audience ? 'shared' : 'ready'
              }
              map={{
                ready: { label: 'Not shared', tone: 'neutral' },
                closed: { label: 'Closed', tone: 'neutral' },
              }}
            />
            <Badge tone="neutral">
              {r.questionCount} question{r.questionCount === 1 ? '' : 's'} · {r.totalMarks} marks
            </Badge>
            <Badge tone="neutral">{r.timeLabel}</Badge>
            {r.overall ? <DifficultyBadge level={r.overall} /> : null}
            {r.closedAt ? <Badge tone="neutral">Closed {formatDateTime(r.closedAt, tz)}</Badge> : null}
          </span>
        }
        actions={
          <>
            <Button asChild iconLeft={<Pencil />}>
              <NextLink href={`/teach/quizzes/${r.itemId}/edit`}>Edit quiz</NextLink>
            </Button>
            {r.status !== 'draft' ? (
              <QuizCloseButton itemId={r.itemId} title={r.title} closed={r.closedAt !== null} />
            ) : null}
            <Button asChild variant="primary" iconLeft={<Send />}>
              <NextLink href={`/teach/library/${r.itemId}?share=1`}>Share</NextLink>
            </Button>
          </>
        }
      />

      <StatGrid>
        <Stat
          label="Shared with"
          value={r.audience}
          unit={r.audience === 1 ? 'student' : 'students'}
          icon={<Users />}
          info="Students in the batches (and individual students) you shared this quiz with."
          hint={
            r.inProgress
              ? `${r.inProgress} taking it now`
              : notStarted
                ? `${notStarted} not started`
                : undefined
          }
        />
        <Stat
          label="Submitted"
          value={r.submitted}
          unit={r.audience ? `/ ${r.audience}` : undefined}
          icon={<Target />}
          info="Students who finished at least one attempt (submitted, or submitted automatically when time ran out)."
        />
        <Stat
          label="Average score"
          value={r.averagePercent === null ? '—' : `${r.averagePercent}%`}
          icon={<Award />}
          info="Average of each student's best score. Answers still waiting for your marks aren't counted yet."
          hint={r.passRate !== null ? `${r.passRate}% passed (pass mark ${r.passMarkPct}%)` : undefined}
        />
        <Stat
          label="To grade"
          value={r.needsGrading}
          icon={<ClipboardCheck />}
          tone={r.needsGrading ? 'warning' : undefined}
          href={r.needsGrading ? `/teach/quizzes/grading?quiz=${r.itemId}` : undefined}
          info="Attempts with long answers waiting for your marks. Their scores show once you've marked them."
        />
      </StatGrid>

      {r.submitted === 0 ? (
        <Card variant="soft">
          <EmptyState
            icon={<Target />}
            title="No results yet"
            description={
              r.audience
                ? 'Results appear here as students submit. Each student’s best score counts.'
                : 'Share the quiz with a batch so students can take it.'
            }
            action={
              r.audience ? undefined : (
                <Button asChild variant="primary" iconLeft={<Send />}>
                  <NextLink href={`/teach/library/${r.itemId}?share=1`}>Share quiz</NextLink>
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <Grid cols={2}>
          <BarChart
            title="Score distribution"
            info="Each student's best score, grouped in bands."
            data={r.distribution.map((d) => ({ label: d.label, value: d.count }))}
          />
          {r.perTopic.length ? (
            <BarChart
              title="By topic (% right)"
              info="Share of answers that were right for questions on each topic (latest attempt per student)."
              horizontal
              data={r.perTopic.map((t) => ({ label: t.name, value: t.percent }))}
            />
          ) : r.byDifficulty ? null : (
            <Card>
              <CardHeader title="By topic" />
              <CardBody>
                <p className="text-small text-ink-3">
                  Tag questions with topics to see how the batch did on each one.
                </p>
              </CardBody>
            </Card>
          )}
          {r.byDifficulty ? (
            <Card>
              <CardHeader
                title="Score by difficulty"
                info="Share of answers that were right at each level (latest attempt per student)."
              />
              <CardBody className="grid gap-4">
                {r.mix ? <DifficultyMix easy={r.mix.easy} medium={r.mix.medium} hard={r.mix.hard} /> : null}
                <ScoreByDifficulty scores={r.byDifficulty} enabled={r.showDifficulty} />
              </CardBody>
            </Card>
          ) : null}
        </Grid>
      )}

      <Card padding="none">
        <div className="p-5 max-sm:p-4">
          <CardHeader
            title="Questions"
            info="How many students got each question right (latest attempt per student)."
          />
        </div>
        <TableContainer bordered={false}>
          <Table className="min-w-[640px]">
            <TableCaption className="sr-only">Right answers per question</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>Question</TableHead>
                <TableHead>Type</TableHead>
                {r.showDifficulty ? <TableHead>Difficulty</TableHead> : null}
                <TableHead>Topic</TableHead>
                <TableHead align="right">Right</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.perQuestion.map((q) => (
                <TableRow key={q.id}>
                  <TableCell numeric>Q{q.position + 1}</TableCell>
                  <TableCell className="max-w-[360px]">
                    <span className="line-clamp-2">{q.prompt}</span>
                  </TableCell>
                  <TableCell>{KIND_SHORT[q.kind] ?? q.kind}</TableCell>
                  {r.showDifficulty ? (
                    <TableCell>
                      {q.difficulty ? <DifficultyBadge level={q.difficulty} compact /> : '—'}
                    </TableCell>
                  ) : null}
                  <TableCell>{q.topicName ?? '—'}</TableCell>
                  <TableCell align="right" numeric>
                    {q.percent === null ? (
                      '—'
                    ) : (
                      <span
                        className={
                          q.percent < 40
                            ? 'font-semibold text-danger'
                            : q.percent < 70
                              ? 'text-warning'
                              : 'text-success'
                        }
                      >
                        {q.percent}% <span className="text-ink-3">({q.correct})</span>
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Card>

      <Card padding="none">
        <div className="p-5 max-sm:p-4">
          <CardHeader
            title="Students"
            info="Best score per student, attempts used and time taken on the latest attempt."
          />
        </div>
        {r.students.length ? (
          <TableContainer bordered={false} stickyFirstColumn>
            <Table className="min-w-[640px]">
              <TableCaption className="sr-only">Results per student</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead align="right">Best score</TableHead>
                  <TableHead align="right">Attempts</TableHead>
                  <TableHead>Latest</TableHead>
                  <TableHead align="right">Time used</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.students.map((s) => (
                  <TableRow key={s.studentId}>
                    <TableCell className="font-medium">{s.name}</TableCell>
                    <TableCell align="right" numeric>
                      {s.bestPercent === null ? '—' : `${s.bestPercent}%`}
                      {r.passMarkPct !== null && s.bestPercent !== null ? (
                        <span className="ml-1 text-caption text-ink-3">
                          {s.bestPercent >= r.passMarkPct ? 'Passed' : 'Below pass'}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell align="right" numeric>
                      {s.attempts}
                    </TableCell>
                    <TableCell>
                      {s.needsGrading ? (
                        <NextLink
                          href={`/teach/quizzes/grading?attempt=${s.lastAttemptId ?? ''}`}
                          className="font-medium text-accent-ink underline-offset-2 hover:underline"
                        >
                          To grade
                        </NextLink>
                      ) : s.lastStatus ? (
                        <span>
                          {STATUS_LABEL[s.lastStatus] ?? s.lastStatus}
                          {s.submittedAt ? (
                            <span className="text-caption text-ink-3">
                              {' '}
                              · {formatDateTime(s.submittedAt, tz)}
                            </span>
                          ) : null}
                        </span>
                      ) : (
                        <span className="text-ink-3">Not started</span>
                      )}
                    </TableCell>
                    <TableCell align="right" numeric>
                      {s.usedSec === null ? '—' : formatSeconds(s.usedSec)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        ) : (
          <div className="px-5 pb-5">
            <p className="text-small text-ink-3">No students yet. Share the quiz with a batch.</p>
          </div>
        )}
      </Card>
    </Page>
  );
}
