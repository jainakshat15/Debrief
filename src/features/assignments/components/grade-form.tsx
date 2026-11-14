'use client';

import { RotateCcw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Alert,
  Button,
  Card,
  CardHeader,
  Cluster,
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  NumberInput,
  Stack,
  Textarea,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { gradeSubmissionAction, returnSubmissionAction } from '../actions';
import { applyLatePenalty } from '../policy';

export interface GradeFormProps {
  submissionId: string;
  studentName: string;
  marks: number;
  rubric: { id: string; label: string; points: number }[] | null;
  rawScore: number | null;
  rubricScores: Record<string, number> | null;
  feedback: string;
  late: boolean;
  penaltyPct: number;
  graded: boolean;
  canGrade: boolean;
  nextHref: string | null;
  doneHref: string;
}

/** The right-hand side of the grader: marks (or rubric), feedback, save, return for a redo. */
export function GradeForm(p: GradeFormProps) {
  const router = useRouter();
  const [score, setScore] = useState<number | null>(p.rawScore ?? Math.round(p.marks * 0.8));
  const [rubricScores, setRubricScores] = useState<Record<string, number>>(
    () => p.rubricScores ?? Object.fromEntries((p.rubric ?? []).map((c) => [c.id, Math.round(c.points * 0.8)])),
  );
  const [feedback, setFeedback] = useState(p.feedback);
  const [returnOpen, setReturnOpen] = useState(false);
  const usingRubric = Boolean(p.rubric?.length);
  const raw = usingRubric ? (p.rubric ?? []).reduce((s, c) => s + (rubricScores[c.id] ?? 0), 0) : (score ?? 0);
  const final = applyLatePenalty(raw, p.late ? p.penaltyPct : 0, p.marks);

  const grade = useAction(gradeSubmissionAction, {
    onSuccess: () => {
      toast.success('Grade saved');
      router.push(p.nextHref ?? p.doneHref);
      router.refresh();
    },
  });
  const scoreError =
    grade.fieldErrors?.score?.[0] ?? (!usingRubric && score !== null && score > p.marks ? `Up to ${p.marks} marks` : undefined);

  return (
    <Card className="lg:sticky lg:top-4">
      <CardHeader title={p.graded ? 'Change the grade' : 'Grade'} titleAs="h2" />
      <Stack gap="md">
        {p.late && (
          <Alert tone="warning" title="Handed in late">
            {p.penaltyPct
              ? `${p.penaltyPct}% comes off the marks: ${raw} → ${final} out of ${p.marks}.`
              : 'This assignment has no late penalty.'}
          </Alert>
        )}
        {usingRubric ? (
          <Stack gap="sm">
            {(p.rubric ?? []).map((c) => (
              <Field key={c.id} label={`${c.label} (out of ${c.points})`} error={grade.fieldErrors?.[`rubric.${c.id}`]?.[0]}>
                <NumberInput
                  value={rubricScores[c.id] ?? null}
                  min={0}
                  max={c.points}
                  step={0.5}
                  onValueChange={(n) => setRubricScores((s) => ({ ...s, [c.id]: n ?? 0 }))}
                />
              </Field>
            ))}
            <p className="text-small text-ink-2">
              Total <strong>{raw}</strong> / {p.marks}
            </p>
          </Stack>
        ) : (
          <Field label={`Marks (out of ${p.marks})`} required error={scoreError}>
            <NumberInput value={score} onValueChange={setScore} min={0} max={p.marks} step={0.5} unit="marks" />
          </Field>
        )}
        <Field label="Feedback" optional hint="The student sees this with their grade.">
          <Textarea
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="One strength, one thing to improve"
            maxLength={10000}
            minRows={4}
          />
        </Field>
        <Cluster justify="between">
          <Button
            variant="ghost"
            iconLeft={<RotateCcw aria-hidden />}
            onClick={() => setReturnOpen(true)}
            disabled={!p.canGrade}
          >
            Return for a redo
          </Button>
          <Button
            variant="primary"
            loading={grade.isPending}
            disabled={!p.canGrade || (!usingRubric && (score === null || score > p.marks))}
            onClick={() =>
              void grade.execute({
                submissionId: p.submissionId,
                score: raw,
                rubricScores: usingRubric ? rubricScores : null,
                feedback,
              })
            }
          >
            {p.nextHref ? 'Save grade and go to next' : 'Save grade'}
          </Button>
        </Cluster>
      </Stack>
      {returnOpen && (
        <ReturnDialog
          submissionId={p.submissionId}
          studentName={p.studentName}
          initial={feedback}
          onClose={(done) => {
            setReturnOpen(false);
            if (done) {
              router.push(p.nextHref ?? p.doneHref);
              router.refresh();
            }
          }}
        />
      )}
    </Card>
  );
}

function ReturnDialog({
  submissionId,
  studentName,
  initial,
  onClose,
}: {
  submissionId: string;
  studentName: string;
  initial: string;
  onClose: (done: boolean) => void;
}) {
  const [text, setText] = useState(initial);
  const first = studentName.split(' ')[0] ?? studentName;
  const ret = useAction(returnSubmissionAction, {
    onSuccess: () => {
      toast.success(`Returned to ${first} for a redo`);
      onClose(true);
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Return to {first} for a redo?</DialogTitle>
          <DialogDescription>
            {first} can hand it in again. Any grade you gave is removed until you grade the new version.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field label="What should they change?" required error={ret.fieldErrors?.feedback?.[0]}>
            <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={10000} minRows={4} />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button
            variant="primary"
            loading={ret.isPending}
            disabled={!text.trim()}
            onClick={() => void ret.execute({ submissionId, feedback: text })}
          >
            Return for a redo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
