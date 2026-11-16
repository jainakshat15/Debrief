'use client';

import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Lock,
  RotateCcw,
  Send,
  XCircle,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DifficultyBadge,
  Field,
  Input,
  Textarea,
  cn,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import type { PublicError } from '@/lib/errors';
import { advanceQuestionAction, saveAnswerAction, submitAttemptAction } from '../actions';
import { isAnswered, scoreAttempt, type GivenAnswer, type GradableQuestion } from '../lib/grading';
import { formatClock, hasQuestionTimer } from '../lib/timer';
import { QUESTION_KIND_HINTS } from '../schemas';
import type { AttemptView, TakingQuestion } from '../server/attempts';

export interface QuizRunnerProps {
  /** `attempt`: a real, server-timed attempt. `preview`: the teacher's "Preview as a student" (nothing is saved). */
  mode: 'attempt' | 'preview';
  view: AttemptView;
  /** Preview only: the answer key used to score locally. */
  previewKey?: GradableQuestion[];
  /** Preview only: "Back to the builder". */
  onExit?: () => void;
}

type Answer = { selected?: number[]; text?: string };
type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const TEXT_KINDS = new Set(['short', 'numeric', 'long']);
const TIME_UP_QUESTION = 'question';

/**
 * The quiz taking screen (prototype "quiz runner"). The server owns the clock: the countdown is computed from the
 * server's deadline and the offset between server and browser time at load, so refreshing never resets it.
 * Answers save as they go (choices straight away, typing after a short pause).
 */
export function QuizRunner({ mode, view, previewKey, onExit }: QuizRunnerProps) {
  const router = useRouter();
  const preview = mode === 'preview';
  const perQuestion = hasQuestionTimer(view.timerMode);
  const resultsHref = `/learn/quizzes/${view.itemId}/results/${view.attemptId}`;
  // Per-question timers: questions not reached yet arrive without content and are filled in as the student advances.
  const [questions, setQuestions] = useState(view.questions);
  const total = questions.length;

  const [offset] = useState(() => Date.parse(view.serverNow) - Date.now());
  const [now, setNow] = useState(() => Date.parse(view.serverNow));
  const [answers, setAnswers] = useState<Record<string, Answer>>(() =>
    Object.fromEntries(view.answers.map((a) => [a.questionId, { selected: a.selected, text: a.text }])),
  );
  const [cur, setCur] = useState(() =>
    Math.min(perQuestion ? (view.position?.index ?? 0) : 0, Math.max(0, total - 1)),
  );
  const [qEndsAt, setQEndsAt] = useState<number | null>(() =>
    view.position?.endsAt ? Date.parse(view.position.endsAt) : null,
  );
  const [lockedUpTo, setLockedUpTo] = useState(() => (perQuestion ? (view.position?.index ?? 0) : 0));
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [failed, setFailed] = useState<{ questionId: string; answer: Answer } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(false);
  const [previewResult, setPreviewResult] = useState<ReturnType<typeof scoreAttempt> | null>(null);
  const [announce, setAnnounce] = useState('');
  const textTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const doneRef = useRef(false);
  const advancingRef = useRef(false);
  const warnedRef = useRef(false);
  const deadline = view.deadlineAt ? Date.parse(view.deadlineAt) : null;

  // ---------------------------------------------------------------- clock
  useEffect(() => {
    if (finished) return;
    const id = setInterval(() => setNow(Date.now() + offset), 500);
    return () => clearInterval(id);
  }, [offset, finished]);

  const quizLeft = deadline === null ? null : Math.max(0, (deadline - now) / 1000);
  const questionLeft = perQuestion && qEndsAt !== null ? Math.max(0, (qEndsAt - now) / 1000) : null;

  // ---------------------------------------------------------------- finishing
  const goToResults = () => {
    doneRef.current = true;
    setFinished(true);
    router.replace(resultsHref);
    router.refresh();
  };

  const handleError = (error: PublicError, retry?: { questionId: string; answer: Answer }) => {
    if (error.code === 'CONFLICT') {
      if (
        error.message.toLowerCase().includes(TIME_UP_QUESTION) &&
        error.message.toLowerCase().includes('locked')
      ) {
        toast.warning(error.message);
        return 'locked' as const;
      }
      toast.info(error.message);
      goToResults();
      return 'finished' as const;
    }
    setSaveState('error');
    if (retry) setFailed(retry);
    return 'error' as const;
  };

  const persist = async (questionId: string, answer: Answer) => {
    if (preview || doneRef.current) return;
    setSaveState('saving');
    const res = await saveAnswerAction({
      attemptId: view.attemptId,
      questionId,
      selected: answer.selected,
      text: answer.text,
    });
    if (res.ok) {
      setSaveState('saved');
      setFailed((f) => (f?.questionId === questionId ? null : f));
    } else {
      handleError(res.error, { questionId, answer });
    }
  };

  const flushText = async (questionId: string) => {
    const t = textTimers.current.get(questionId);
    if (!t) return;
    clearTimeout(t);
    textTimers.current.delete(questionId);
    const a = answers[questionId];
    if (a) await persist(questionId, a);
  };

  const submitNow = async (auto: boolean) => {
    if (doneRef.current) return;
    setBusy(true);
    setConfirmOpen(false);
    for (const qid of [...textTimers.current.keys()]) await flushText(qid);
    if (preview) {
      const given: GivenAnswer[] = Object.entries(answers).map(([questionId, a]) => ({ questionId, ...a }));
      setPreviewResult(scoreAttempt(previewKey ?? [], given));
      doneRef.current = true;
      setFinished(true);
      setBusy(false);
      return;
    }
    const res = await submitAttemptAction({ attemptId: view.attemptId });
    if (res.ok) {
      toast.success(auto ? "Time's up. Your answers were submitted." : 'Quiz submitted');
      goToResults();
    } else if (res.error.code === 'CONFLICT' || res.error.code === 'NOT_FOUND') {
      toast.info(res.error.message);
      goToResults();
    } else {
      setBusy(false);
      toast.error("Couldn't submit", { description: `${res.error.message} Your answers are saved.` });
    }
  };

  const advance = async (fromIndex: number) => {
    if (advancingRef.current || doneRef.current) return;
    advancingRef.current = true;
    const q = questions[fromIndex];
    if (q) await flushText(q.id);
    if (preview) {
      const next = fromIndex + 1;
      if (next >= total) {
        advancingRef.current = false;
        await submitNow(false);
        return;
      }
      setCur(next);
      setLockedUpTo(next);
      setQEndsAt(Date.now() + offset + (questions[next]?.timeLimitSec ?? 30) * 1000);
      advancingRef.current = false;
      return;
    }
    setBusy(true);
    const res = await advanceQuestionAction({ attemptId: view.attemptId, fromIndex });
    setBusy(false);
    advancingRef.current = false;
    if (!res.ok) {
      handleError(res.error);
      return;
    }
    if (res.data.finished) {
      toast.success('Quiz submitted');
      goToResults();
      return;
    }
    const reached = res.data.question;
    if (reached) setQuestions((prev) => prev.map((x, i) => (i === res.data.index ? reached : x)));
    setCur(res.data.index);
    setLockedUpTo(res.data.index);
    setQEndsAt(res.data.endsAt ? Date.parse(res.data.endsAt) : null);
  };

  const onQuizTimeUp = useEffectEvent(() => void submitNow(true));
  const onQuestionTimeUp = useEffectEvent(() => {
    toast.info("Time's up for this question.");
    void advance(cur);
  });
  const quizOver = quizLeft !== null && quizLeft <= 0;
  const questionOver = questionLeft !== null && questionLeft <= 0;

  // Whole-quiz time out → submit.
  useEffect(() => {
    if (quizOver && !doneRef.current) onQuizTimeUp();
  }, [quizOver]);

  // Per-question time out → move on (and lock).
  useEffect(() => {
    if (questionOver && !quizOver && !doneRef.current) onQuestionTimeUp();
  }, [questionOver, quizOver, cur]);

  // One-minute warning for screen readers.
  useEffect(() => {
    if (quizLeft !== null && quizLeft <= 60 && quizLeft > 0 && !warnedRef.current) {
      warnedRef.current = true;
      setAnnounce('One minute left.');
    }
  }, [quizLeft]);

  useEffect(() => {
    const timers = textTimers.current;
    return () => {
      for (const t of timers.values()) clearTimeout(t);
    };
  }, []);

  // ---------------------------------------------------------------- answering
  const q = questions[cur];
  const locked = perQuestion && cur < lockedUpTo;
  const unanswered = questions.filter(
    (x) => !isAnswered(x.kind, { questionId: x.id, ...answers[x.id] }),
  ).length;

  const setChoice = (question: TakingQuestion, index: number) => {
    if (locked || finished) return;
    const prev = answers[question.id]?.selected ?? [];
    const selected =
      question.kind === 'multi'
        ? prev.includes(index)
          ? prev.filter((i) => i !== index)
          : [...prev, index].sort((a, b) => a - b)
        : [index];
    const next = { selected };
    setAnswers((a) => ({ ...a, [question.id]: next }));
    void persist(question.id, next);
  };

  const setText = (question: TakingQuestion, text: string) => {
    if (locked || finished) return;
    const next = { text };
    setAnswers((a) => ({ ...a, [question.id]: next }));
    if (preview) return;
    const old = textTimers.current.get(question.id);
    if (old) clearTimeout(old);
    setSaveState('saving');
    textTimers.current.set(
      question.id,
      setTimeout(() => {
        textTimers.current.delete(question.id);
        void persist(question.id, next);
      }, 600),
    );
  };

  const go = async (index: number) => {
    if (perQuestion || index < 0 || index >= total) return;
    if (q) await flushText(q.id);
    setCur(index);
  };

  const trySubmit = () => {
    if (unanswered > 0) setConfirmOpen(true);
    else void submitNow(false);
  };

  // ---------------------------------------------------------------- preview result
  if (preview && previewResult) {
    return (
      <PreviewSummary
        view={view}
        result={previewResult}
        onExit={onExit}
        onRestart={() => {
          doneRef.current = false;
          setFinished(false);
          setPreviewResult(null);
          setAnswers({});
          setCur(0);
          setLockedUpTo(0);
          setQEndsAt(
            perQuestion ? Date.now() + offset + (questions[0]?.timeLimitSec ?? 30) * 1000 : null,
          );
        }}
      />
    );
  }

  if (!q) {
    return <Alert tone="info">This quiz has no questions yet.</Alert>;
  }

  const clockLeft = questionLeft ?? quizLeft;
  const clockWarn = questionLeft !== null ? questionLeft <= 10 : quizLeft !== null && quizLeft <= 60;
  const clockDanger = questionLeft !== null ? questionLeft <= 5 : quizLeft !== null && quizLeft <= 15;
  const answer = answers[q.id];
  const kindHint = QUESTION_KIND_HINTS[q.kind];

  return (
    <div className="grid gap-4" data-testid="quiz-runner">
      {preview ? (
        <Alert tone="info" title="Preview as a student">
          Nothing is saved. Answers are marked with your answer key when you submit.
        </Alert>
      ) : null}
      <div className="sticky top-0 z-(--z-sticky) -mx-(--gutter) flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-(--gutter) py-2 md:static md:mx-0 md:rounded-md md:border">
        <span className="text-small text-ink-2">
          <b className="text-ink">Question {cur + 1}</b> of {total}
        </span>
        {clockLeft === null ? (
          <span className="inline-flex items-center gap-1 text-small text-ink-3">
            <Clock aria-hidden className="size-4" /> No time limit
          </span>
        ) : (
          <span
            role="timer"
            aria-live="off"
            aria-label={`${formatClock(Math.ceil(clockLeft))} ${questionLeft !== null ? 'left for this question' : 'left'}`}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-small font-semibold',
              clockDanger
                ? 'bg-danger-soft text-danger'
                : clockWarn
                  ? 'bg-warning-soft text-warning'
                  : 'bg-surface-2 text-ink',
            )}
          >
            <Clock aria-hidden className="size-4" />
            <span className="font-mono tabular">{formatClock(Math.ceil(clockLeft))}</span>
            <span className="font-normal">{questionLeft !== null ? 'for this question' : 'left'}</span>
          </span>
        )}
        <SaveIndicator
          state={preview ? 'idle' : saveState}
          onRetry={failed ? () => void persist(failed.questionId, failed.answer) : undefined}
        />
      </div>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>

      <nav aria-label="Questions" className="flex flex-wrap gap-1.5">
        {questions.map((x, i) => {
          const done = isAnswered(x.kind, { questionId: x.id, ...answers[x.id] });
          const isCur = i === cur;
          const isLocked = perQuestion && i < lockedUpTo;
          return (
            <button
              key={x.id}
              type="button"
              disabled={perQuestion}
              onClick={() => void go(i)}
              aria-current={isCur ? 'step' : undefined}
              aria-label={`Question ${i + 1}${done ? ', answered' : ', not answered'}${isLocked ? ', locked' : ''}`}
              className={cn(
                'relative grid size-10 place-items-center rounded-sm border text-small font-semibold tabular focus-visible:focus-ring disabled:cursor-default',
                isCur
                  ? 'border-accent bg-accent text-accent-contrast'
                  : done
                    ? 'border-accent bg-accent-soft text-accent-ink'
                    : 'border-line-strong bg-surface text-ink-2',
                isLocked && !isCur && 'opacity-60',
              )}
            >
              {i + 1}
              {done && !isCur ? (
                <Check
                  aria-hidden
                  className="absolute -top-1 -right-1 size-3.5 rounded-full bg-surface text-accent-ink"
                />
              ) : null}
            </button>
          );
        })}
      </nav>

      <Card className="grid gap-4">
        {q.section ? <span className="eyebrow">{q.section}</span> : null}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="min-w-0 flex-1 text-h3 whitespace-pre-wrap text-ink">{q.prompt}</h2>
          <span className="flex items-center gap-2">
            {q.difficulty ? <DifficultyBadge level={q.difficulty} /> : null}
            <span className="text-small text-ink-3">
              {q.marks} mark{q.marks === 1 ? '' : 's'}
            </span>
          </span>
        </div>
        <span className="text-small text-ink-3">{kindHint}</span>

        {TEXT_KINDS.has(q.kind) ? (
          <Field label="Your answer" hideLabel={q.kind !== 'long'}>
            {q.kind === 'long' ? (
              <Textarea
                value={answer?.text ?? ''}
                onChange={(e) => setText(q, e.target.value)}
                onBlur={() => void flushText(q.id)}
                disabled={locked}
                minRows={6}
                maxLength={20000}
                placeholder="Write your answer"
              />
            ) : (
              <Input
                value={answer?.text ?? ''}
                onChange={(e) => setText(q, e.target.value)}
                onBlur={() => void flushText(q.id)}
                disabled={locked}
                inputMode={q.kind === 'numeric' ? 'decimal' : 'text'}
                autoComplete="off"
                placeholder={q.kind === 'numeric' ? 'Type a number' : 'Type your answer'}
              />
            )}
          </Field>
        ) : (
          <div
            role={q.kind === 'multi' ? 'group' : 'radiogroup'}
            aria-label={`Answers for question ${cur + 1}`}
            className="grid gap-2"
          >
            {q.options.map((o) => {
              const on = answer?.selected?.includes(o.index) ?? false;
              return (
                <button
                  key={o.index}
                  type="button"
                  role={q.kind === 'multi' ? 'checkbox' : 'radio'}
                  aria-checked={on}
                  disabled={locked}
                  onClick={() => setChoice(q, o.index)}
                  className={cn(
                    'flex min-h-11 w-full items-center gap-3 rounded-md border px-4 py-2.5 text-left text-body focus-visible:focus-ring disabled:cursor-not-allowed disabled:opacity-70',
                    on
                      ? 'border-accent bg-accent-soft text-ink'
                      : 'border-line-strong bg-surface text-ink hover:bg-surface-2',
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'grid size-5 shrink-0 place-items-center border',
                      q.kind === 'multi' ? 'rounded-xs' : 'rounded-full',
                      on ? 'border-accent bg-accent text-accent-contrast' : 'border-line-strong',
                    )}
                  >
                    {on ? <Check className="size-3.5" /> : null}
                  </span>
                  <span className="min-w-0 flex-1 whitespace-pre-wrap">{o.label}</span>
                </button>
              );
            })}
          </div>
        )}
        {locked ? (
          <p className="inline-flex items-center gap-2 text-small text-ink-2">
            <Lock aria-hidden className="size-4" /> Time&apos;s up for this question. Your answer is locked.
          </p>
        ) : null}
        {q.hint ? <p className="text-small text-ink-3">Hint: {q.hint}</p> : null}
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2 max-sm:[&>*]:flex-1">
        <span>
          {!perQuestion && cur > 0 ? (
            <Button iconLeft={<ArrowLeft aria-hidden />} onClick={() => void go(cur - 1)}>
              Previous
            </Button>
          ) : null}
        </span>
        <span className="flex flex-wrap justify-end gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
          {cur < total - 1 ? (
            <Button
              iconRight={<ArrowRight aria-hidden />}
              loading={busy && perQuestion}
              onClick={() => (perQuestion ? void advance(cur) : void go(cur + 1))}
            >
              {perQuestion ? 'Next question' : 'Next'}
            </Button>
          ) : null}
          <Button
            variant={cur === total - 1 ? 'primary' : 'secondary'}
            iconLeft={<Send aria-hidden />}
            loading={busy && !perQuestion}
            loadingText="Submitting…"
            onClick={() => (perQuestion && cur < total - 1 ? setConfirmOpen(true) : trySubmit())}
          >
            Submit quiz
          </Button>
        </span>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Submit the quiz?"
        description={
          unanswered > 0
            ? `${unanswered} question${unanswered === 1 ? ' is' : 's are'} unanswered. Submit anyway?`
            : 'You can’t change your answers after you submit.'
        }
        confirmLabel="Submit quiz"
        cancelLabel="Keep going"
        onConfirm={() => submitNow(false)}
      />
    </div>
  );
}

function SaveIndicator({ state, onRetry }: { state: SaveState; onRetry?: () => void }) {
  if (state === 'idle') return <span className="text-caption text-ink-3">Answers save as you go</span>;
  if (state === 'saving')
    return (
      <span className="text-caption text-ink-3" aria-live="polite">
        Saving…
      </span>
    );
  if (state === 'saved')
    return (
      <span className="inline-flex items-center gap-1 text-caption text-success" aria-live="polite">
        <CheckCircle2 aria-hidden className="size-3.5" /> Saved
      </span>
    );
  return (
    <span className="inline-flex items-center gap-2 text-caption text-danger" role="alert">
      <XCircle aria-hidden className="size-3.5" /> Not saved
      {onRetry ? (
        <Button size="sm" variant="ghost" iconLeft={<RotateCcw aria-hidden />} onClick={onRetry}>
          Retry
        </Button>
      ) : null}
    </span>
  );
}

function PreviewSummary({
  view,
  result,
  onExit,
  onRestart,
}: {
  view: AttemptView;
  result: ReturnType<typeof scoreAttempt>;
  onExit?: () => void;
  onRestart: () => void;
}) {
  const byId = useMemo(() => new Map(result.answers.map((a) => [a.questionId, a])), [result.answers]);
  return (
    <div className="grid gap-4">
      <Card className="flex flex-wrap items-center gap-6">
        <div className="grid">
          <span className="eyebrow">Score in preview</span>
          <b className="font-display text-display text-ink">
            {result.score}
            <small className="text-h3 text-ink-3"> / {result.maxScore}</small>
          </b>
        </div>
        <div className="grid gap-1 text-small text-ink-2">
          <span>
            {result.correctCount} of {result.questionCount} correct
          </span>
          {result.needsGrading ? <span>Long answers are marked by you after students submit.</span> : null}
        </div>
        <span className="grow" />
        <div className="flex flex-wrap gap-2">
          <Button iconLeft={<RotateCcw aria-hidden />} onClick={onRestart}>
            Preview again
          </Button>
          {onExit ? (
            <Button variant="primary" iconLeft={<ArrowLeft aria-hidden />} onClick={onExit}>
              Back to the builder
            </Button>
          ) : null}
        </div>
      </Card>
      <ol className="grid gap-2" aria-label="Answers">
        {view.questions.map((q, i) => {
          const a = byId.get(q.id);
          return (
            <li
              key={q.id}
              className="flex flex-wrap items-start gap-3 rounded-md border border-line bg-surface p-3"
            >
              <span className="font-semibold text-ink">Q{i + 1}.</span>
              <span className="min-w-0 flex-1 text-small text-ink">{q.prompt}</span>
              {a?.pending ? (
                <Badge tone="warning">Marked by you</Badge>
              ) : a?.correct ? (
                <Badge tone="success" icon={<CheckCircle2 aria-hidden className="size-3.5" />}>
                  Correct
                </Badge>
              ) : (
                <Badge tone="danger" icon={<XCircle aria-hidden className="size-3.5" />}>
                  {a && isAnswered(q.kind, a) ? 'Wrong' : 'Not answered'}
                </Badge>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
