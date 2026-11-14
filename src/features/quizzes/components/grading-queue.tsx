'use client';

import { CheckCircle2, ClipboardCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardBody,
  EmptyState,
  Field,
  NumberInput,
  Textarea,
  cn,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { gradeAnswerAction } from '../actions';

export interface GradingItem {
  attemptId: string;
  itemId: string;
  quizTitle: string;
  questionId: string;
  questionNo: number;
  prompt: string;
  modelAnswer: string | null;
  answerText: string;
  marks: number;
  studentName: string;
  submittedAt: string | null;
  submittedLabel: string | null;
}

/** Long answers waiting for marks, one card each, graded in place. */
export function GradingQueue({
  items,
  highlightAttempt,
}: {
  items: GradingItem[];
  highlightAttempt: string | null;
}) {
  const router = useRouter();
  const [done, setDone] = useState<Set<string>>(new Set());
  const left = items.filter((i) => !done.has(`${i.attemptId}:${i.questionId}`));

  if (left.length === 0) {
    return (
      <Card variant="soft">
        <EmptyState
          icon={<CheckCircle2 />}
          title="Nothing to grade"
          description="Long answers from quizzes land here when students submit. Everything else is marked automatically."
          action={
            <Button asChild>
              <Link href="/teach/quizzes">Back to quizzes</Link>
            </Button>
          }
        />
      </Card>
    );
  }
  return (
    <ol className="grid gap-4" aria-label="Answers to grade">
      {left.map((item) => (
        <li key={`${item.attemptId}:${item.questionId}`}>
          <GradeCard
            item={item}
            highlighted={item.attemptId === highlightAttempt}
            onGraded={(remaining) => {
              setDone((s) => new Set(s).add(`${item.attemptId}:${item.questionId}`));
              if (remaining === 0) router.refresh();
            }}
          />
        </li>
      ))}
    </ol>
  );
}

function GradeCard({
  item,
  highlighted,
  onGraded,
}: {
  item: GradingItem;
  highlighted: boolean;
  onGraded: (remaining: number) => void;
}) {
  const [earned, setEarned] = useState<number | null>(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState<string | null>(null);
  const grade = useAction(gradeAnswerAction, { silent: true });

  const submit = async () => {
    if (earned === null) {
      setError(`Give between 0 and ${item.marks} marks`);
      return;
    }
    setError(null);
    const res = await grade.execute({
      attemptId: item.attemptId,
      questionId: item.questionId,
      earned,
      feedback: feedback.trim() || null,
    });
    if (!res.ok) {
      const fe = res.error.fieldErrors?.earned;
      setError(Array.isArray(fe) ? (fe[0] ?? res.error.message) : res.error.message);
      toast.error("Couldn't save the marks", { description: res.error.message });
      return;
    }
    toast.success(
      res.data.remaining === 0 && res.data.percent !== null
        ? `Marks saved · ${item.studentName} scored ${res.data.percent}%`
        : `Marks saved for ${item.studentName}`,
    );
    onGraded(res.data.remaining);
  };

  return (
    <Card className={cn(highlighted && 'border-accent shadow-sm')} id={`grade-${item.attemptId}`}>
      <CardBody className="grid gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Avatar name={item.studentName} size="sm" decorative />
          <div className="grid min-w-0 flex-1">
            <span className="font-semibold text-ink">{item.studentName}</span>
            <span className="text-caption text-ink-3">
              <Link
                href={`/teach/quizzes/${item.itemId}`}
                className="text-accent-ink underline-offset-2 hover:underline"
              >
                {item.quizTitle}
              </Link>
              {' · '}Question {item.questionNo}
              {item.submittedLabel ? ` · submitted ${item.submittedLabel}` : ''}
            </span>
          </div>
          <Badge tone="warning" icon={<ClipboardCheck aria-hidden className="size-3.5" />}>
            {item.marks} mark{item.marks === 1 ? '' : 's'}
          </Badge>
        </div>
        <div className="grid gap-1">
          <span className="eyebrow">Question</span>
          <p className="whitespace-pre-wrap text-body text-ink">{item.prompt}</p>
        </div>
        {item.modelAnswer ? (
          <div className="grid gap-1 rounded-sm bg-surface-2 p-3">
            <span className="eyebrow">Model answer</span>
            <p className="whitespace-pre-wrap text-small text-ink-2">{item.modelAnswer}</p>
          </div>
        ) : null}
        <div className="grid gap-1 rounded-sm border border-line p-3">
          <span className="eyebrow">{item.studentName.split(' ')[0]}’s answer</span>
          <p className="whitespace-pre-wrap text-body text-ink">{item.answerText}</p>
        </div>
        <div className="grid grid-cols-[160px_1fr] items-start gap-3 max-sm:grid-cols-1">
          <Field label="Marks" required error={error}>
            <NumberInput
              value={earned}
              min={0}
              max={item.marks}
              step={0.5}
              unit={`/ ${item.marks}`}
              onValueChange={setEarned}
            />
          </Field>
          <Field label="Feedback" optional hint="The student sees this with their result.">
            <Textarea
              value={feedback}
              minRows={2}
              maxLength={2000}
              onChange={(e) => setFeedback(e.target.value)}
            />
          </Field>
        </div>
        <div className="flex justify-end">
          <Button variant="primary" loading={grade.isPending} onClick={() => void submit()}>
            Save marks
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
