'use client';

import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  EyeOff,
  Hourglass,
  MessageSquare,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import NextLink from 'next/link';
import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  DifficultyBadge,
  EmptyState,
  cn,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { formatSeconds } from '@/lib/dates';
import { startAttemptAction } from '../actions';
import type { AttemptResult, ReviewItem } from '../server/attempts';

/**
 * A student's result: score, pass mark, time used, score by difficulty and a per-question review with
 * explanations — or a "results are hidden" note when the teacher keeps them back.
 */
export function QuizResultView({
  result,
  scoreByDifficulty,
}: {
  result: AttemptResult;
  /** Server-rendered `<ScoreByDifficulty>` (from `@/features/difficulty`); omitted when difficulty is off. */
  scoreByDifficulty?: ReactNode;
}) {
  const router = useRouter();
  const retry = useAction(startAttemptAction, {
    onSuccess: (data) => router.push(`/learn/quizzes/${result.itemId}/take/${data.attemptId}`),
    onError: (e) => toast.error("Couldn't start the quiz", { description: e.message }),
  });
  const pending = result.review.filter((r) => r.pending).length;
  const attemptsLeft =
    result.attemptsAllowed === 0 ? null : Math.max(0, result.attemptsAllowed - result.attemptsUsed);

  const retryButton = result.canRetry ? (
    <Button
      iconLeft={<RotateCcw aria-hidden />}
      loading={retry.isPending}
      loadingText="Starting…"
      onClick={() => void retry.execute({ itemId: result.itemId })}
    >
      Try again
    </Button>
  ) : null;

  return (
    <div className="grid gap-4">
      {result.status === 'auto_submitted' ? (
        <Alert tone="warning" icon={<Clock aria-hidden />} title="Time ran out">
          Your answers were submitted automatically when the timer reached zero.
        </Alert>
      ) : null}

      {!result.visible ? (
        <Card>
          <EmptyState
            icon={<EyeOff aria-hidden />}
            title="Submitted"
            description={result.hiddenReason ?? 'Your teacher will share the results later.'}
            action={
              <Button asChild>
                <NextLink href="/learn/quizzes">Back to quizzes</NextLink>
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <Card className="flex flex-wrap items-center gap-x-8 gap-y-4">
            <div className="grid">
              <span className="eyebrow">Your score</span>
              <b className="font-display text-display text-ink tabular">
                {result.score ?? 0}
                <small className="text-h3 text-ink-3"> / {result.maxScore ?? 0}</small>
              </b>
              {result.percent !== null ? (
                <span className="text-small text-ink-2">{result.percent}%</span>
              ) : null}
            </div>
            <div className="grid gap-1.5 text-small text-ink-2">
              {result.correctCount !== null && result.questionCount !== null ? (
                <span>
                  {result.correctCount} of {result.questionCount} correct
                </span>
              ) : null}
              {result.usedSec !== null ? <span>Time used {formatSeconds(result.usedSec)}</span> : null}
              {result.passMarkPct !== null && result.passed !== null ? (
                <span>
                  <Badge tone={result.passed ? 'success' : 'danger'}>
                    {result.passed ? 'Passed' : 'Not passed'} · pass mark {result.passMarkPct}%
                  </Badge>
                </span>
              ) : null}
              {attemptsLeft !== null ? (
                <span className="text-ink-3">
                  {attemptsLeft > 0
                    ? `${attemptsLeft} attempt${attemptsLeft === 1 ? '' : 's'} left · your best score counts`
                    : 'No attempts left'}
                </span>
              ) : null}
            </div>
            <span className="grow" />
            <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>*]:flex-1">{retryButton}</div>
          </Card>

          {result.needsGrading ? (
            <Alert tone="info" icon={<Hourglass aria-hidden />} title="Waiting for your teacher">
              Waiting for your teacher to mark {pending} answer{pending === 1 ? '' : 's'}. Your score will
              update when they do.
            </Alert>
          ) : null}

          {result.byDifficulty && scoreByDifficulty ? (
            <Card>
              <CardHeader
                title="Your score by difficulty"
                info="How many questions you got right at each level in this attempt."
              />
              <CardBody>{scoreByDifficulty}</CardBody>
            </Card>
          ) : null}

          <section className="grid gap-3" aria-labelledby="review-heading">
            <h2 id="review-heading" className="text-h2 text-ink">
              Review
            </h2>
            <ol className="grid gap-3">
              {result.review.map((r, i) => (
                <li key={r.id}>
                  <ReviewCard item={r} n={i + 1} />
                </li>
              ))}
            </ol>
          </section>
        </>
      )}

      <div className="flex flex-wrap gap-2">
        <Button asChild variant="ghost" iconLeft={<ArrowLeft aria-hidden />}>
          <NextLink href="/learn/quizzes">All quizzes</NextLink>
        </Button>
      </div>
    </div>
  );
}

function ReviewCard({ item: r, n }: { item: ReviewItem; n: number }) {
  const status = r.pending
    ? {
        tone: 'warning' as const,
        label: 'Waiting for marks',
        icon: <Hourglass aria-hidden className="size-3.5" />,
      }
    : r.correct
      ? {
          tone: 'success' as const,
          label: r.kind === 'long' ? `${r.earned}/${r.marks} marks` : 'Correct',
          icon: <CheckCircle2 aria-hidden className="size-3.5" />,
        }
      : r.answered
        ? {
            tone: 'danger' as const,
            label: r.kind === 'long' ? `${r.earned}/${r.marks} marks` : 'Wrong',
            icon: <XCircle aria-hidden className="size-3.5" />,
          }
        : { tone: 'neutral' as const, label: r.timedOut ? 'Time ran out' : 'Not answered', icon: null };
  const selected = r.answer?.selected ?? [];
  return (
    <Card padding="sm" className="grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 flex-1 font-semibold whitespace-pre-wrap text-ink">
          <span className="text-ink-3">Q{n}.</span> {r.prompt}
        </p>
        <span className="flex flex-wrap items-center gap-2">
          {r.difficulty ? <DifficultyBadge level={r.difficulty} compact /> : null}
          <Badge tone={status.tone} icon={status.icon}>
            {status.label}
          </Badge>
        </span>
      </div>

      {r.kind === 'single' || r.kind === 'multi' || r.kind === 'true_false' ? (
        <ul className="grid gap-1.5">
          {r.options.map((o, oi) => {
            const right = r.correctIndexes.includes(oi);
            const picked = selected.includes(oi);
            return (
              <li
                key={oi}
                className={cn(
                  'flex flex-wrap items-center gap-2 rounded-sm border px-3 py-2 text-small',
                  right
                    ? 'border-success bg-success-soft text-ink'
                    : picked
                      ? 'border-danger bg-danger-soft text-ink'
                      : 'border-line text-ink-2',
                )}
              >
                {right ? (
                  <CheckCircle2 aria-hidden className="size-4 text-success" />
                ) : picked ? (
                  <XCircle aria-hidden className="size-4 text-danger" />
                ) : (
                  <span aria-hidden className="size-4" />
                )}
                <span className="min-w-0 flex-1">{o}</span>
                {picked ? <span className="text-caption font-semibold">Your answer</span> : null}
                {right ? <span className="sr-only">(correct answer)</span> : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="grid gap-1 text-small">
          <p className="text-ink-2">
            Your answer:{' '}
            <span className="font-semibold whitespace-pre-wrap text-ink">
              {r.answer?.text?.trim() || '—'}
            </span>
          </p>
          {r.kind === 'short' ? <p className="text-ink-2">Accepted: {r.acceptedAnswers.join(', ')}</p> : null}
          {r.kind === 'numeric' && r.numericAnswer !== null ? (
            <p className="text-ink-2">
              Correct: {r.numericAnswer}
              {r.tolerance ? ` (± ${r.tolerance})` : ''}
            </p>
          ) : null}
        </div>
      )}

      {r.explanation && !(r.kind === 'long' && r.pending) ? (
        <p className="rounded-sm bg-surface-2 p-3 text-small text-ink-2">{r.explanation}</p>
      ) : null}
      {r.feedback ? (
        <p className="inline-flex gap-2 text-small text-ink-2">
          <MessageSquare aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            <b className="text-ink">Teacher&apos;s feedback:</b> {r.feedback}
          </span>
        </p>
      ) : null}
    </Card>
  );
}
