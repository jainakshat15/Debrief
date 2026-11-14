import { Award, Clock, Hash, MessageSquareQuote, Repeat, Target, Timer } from 'lucide-react';
import type { Metadata } from 'next';
import NextLink from 'next/link';
import { Suspense } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  DescriptionList,
  DifficultyBadge,
  DifficultyMix,
  List,
  ListItem,
  Page,
  PageHeader,
  SkeletonPage,
} from '@/components/ui';
import { formatDateTime } from '@/lib/dates';
import { loadOr, studentPage } from '@/features/content_library/page-guards';
import { getQuizIntro } from '@/features/quizzes/server/attempts';
import { StartQuizButton } from '../_components/start-quiz-button';

export const metadata: Metadata = { title: 'Quiz' };

export default function QuizIntroPage({ params }: PageProps<'/learn/quizzes/[itemId]'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <QuizIntro params={params} />
    </Suspense>
  );
}

const TIMER_TIPS: Record<string, string> = {
  none: 'Take your time. Nothing is submitted until you press Submit.',
  quiz: 'One countdown for the whole quiz. When it reaches zero, your answers are submitted automatically.',
  question:
    'Each question has its own countdown. When it runs out the quiz moves on, and you can’t go back to earlier questions.',
  both: 'Each question has its own countdown inside an overall time limit. Your answers are submitted when time runs out.',
};

async function QuizIntro({ params }: { params: Promise<{ itemId: string }> }) {
  const { itemId } = await params;
  const guard = await studentPage(`/learn/quizzes/${itemId}`, ['content_library', 'quizzes']);
  if (!guard.ok) return guard.node;
  const loaded = await loadOr(() => getQuizIntro(guard.ctx, itemId), 'student');
  if (!loaded.ok) return loaded.node;
  const q = loaded.data;
  const tz = guard.ctx.timeZone;
  const attemptsLabel =
    q.attemptsAllowed === 0
      ? 'Unlimited · your best score counts'
      : q.attemptsAllowed === 1
        ? '1 attempt'
        : `${q.attemptsAllowed} attempts · your best score counts`;

  return (
    <Page width="narrow">
      <PageHeader
        backHref="/learn/quizzes"
        backLabel="All quizzes"
        eyebrow={`Quiz from ${q.teacherName}`}
        title={q.title}
        meta={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone="info" icon={<Target aria-hidden className="size-3.5" />}>
              Quiz
            </Badge>
            {q.difficulty ? <DifficultyBadge level={q.difficulty} /> : null}
          </span>
        }
      />
      {q.message ? (
        <Card variant="soft" padding="sm" className="flex gap-3">
          <MessageSquareQuote aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-3" />
          <p className="text-small text-ink-2">
            <span className="font-semibold text-ink">{q.teacherName}:</span> “{q.message}”
          </p>
        </Card>
      ) : null}
      <Card>
        <CardHeader title="Before you start" info={TIMER_TIPS[q.timerMode]} />
        <CardBody className="grid gap-4">
          {q.instructions ? (
            <p className="text-body whitespace-pre-wrap text-ink-2">{q.instructions}</p>
          ) : null}
          <DescriptionList
            columns={2}
            items={[
              {
                term: 'Questions',
                description: (
                  <span className="inline-flex items-center gap-1">
                    <Hash aria-hidden className="size-4 text-ink-3" />
                    {q.questionCount}
                  </span>
                ),
              },
              {
                term: 'Marks',
                description: (
                  <span className="inline-flex items-center gap-1">
                    <Award aria-hidden className="size-4 text-ink-3" />
                    {q.totalMarks}
                  </span>
                ),
              },
              {
                term: 'Time',
                description: (
                  <span className="inline-flex items-center gap-1">
                    <Timer aria-hidden className="size-4 text-ink-3" />
                    {q.timeLabel}
                  </span>
                ),
              },
              {
                term: 'Attempts',
                description: (
                  <span className="inline-flex items-center gap-1">
                    <Repeat aria-hidden className="size-4 text-ink-3" />
                    {attemptsLabel}
                  </span>
                ),
              },
              ...(q.closesAt
                ? [
                    {
                      term: 'Closes',
                      description: (
                        <span className="inline-flex items-center gap-1">
                          <Clock aria-hidden className="size-4 text-ink-3" />
                          {formatDateTime(q.closesAt, { timeZone: tz })}
                        </span>
                      ),
                    },
                  ]
                : []),
              ...(q.passMarkPct !== null ? [{ term: 'Pass mark', description: `${q.passMarkPct}%` }] : []),
            ]}
          />
          {q.topicNames.length ? (
            <div className="grid gap-1">
              <span className="eyebrow">{q.topicNames.length === 1 ? 'Topic' : 'Topics'}</span>
              <ul className="flex flex-wrap gap-1.5" aria-label="Topics in this quiz">
                {q.topicNames.map((name, i) => (
                  <li key={`${i}-${name}`}>
                    <Badge tone="neutral">{name}</Badge>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {q.mix ? (
            <div className="grid gap-1">
              <span className="eyebrow">Difficulty mix</span>
              <DifficultyMix easy={q.mix.easy} medium={q.mix.medium} hard={q.mix.hard} />
            </div>
          ) : null}
          {q.timerMode !== 'none' ? (
            <Alert tone="info" title="The timer keeps running">
              Once you start, the clock runs even if you close the page. Your answers save as you go.
            </Alert>
          ) : null}
          <div className="flex flex-wrap items-center gap-3 max-sm:[&>*]:w-full">
            {q.inProgressAttemptId ? (
              <Button asChild variant="primary">
                <NextLink href={`/learn/quizzes/${q.itemId}/take/${q.inProgressAttemptId}`}>
                  Resume quiz
                </NextLink>
              </Button>
            ) : q.canStart ? (
              <StartQuizButton
                itemId={q.itemId}
                retry={q.attemptsUsed > 0}
                label={q.attemptsUsed > 0 ? 'Try again' : 'Start quiz'}
              />
            ) : (
              <p className="text-small font-semibold text-ink-2" role="status">
                {q.blockedReason}
              </p>
            )}
          </div>
        </CardBody>
      </Card>
      {q.attempts.length ? (
        <Card>
          <CardHeader title="Your attempts" titleAs="h2" />
          <List>
            {q.attempts.map((a) => (
              <ListItem
                key={a.id}
                href={`/learn/quizzes/${q.itemId}/results/${a.id}`}
                title={`Attempt ${a.attemptNo}`}
                description={
                  a.submittedAt ? `Submitted ${formatDateTime(a.submittedAt, { timeZone: tz })}` : undefined
                }
                trailing={
                  a.needsGrading ? (
                    <Badge tone="warning">Waiting for marks</Badge>
                  ) : a.percent !== null ? (
                    <Badge tone={a.percent >= 50 ? 'success' : 'warning'}>{a.percent}%</Badge>
                  ) : (
                    <Badge tone="neutral">
                      {a.status === 'auto_submitted' ? 'Time ran out' : 'Submitted'}
                    </Badge>
                  )
                }
              />
            ))}
          </List>
        </Card>
      ) : null}
    </Page>
  );
}
