'use client';

import { ArrowDown, ArrowUp, Copy, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { useId } from 'react';
import {
  Card,
  Checkbox,
  DifficultyPicker,
  Field,
  IconButton,
  Input,
  NumberInput,
  Select,
  TagInput,
  Textarea,
  Button,
  cn,
} from '@/components/ui';
import { QUESTION_KIND_LABELS, QUESTION_KINDS_ORDER, type QuestionKindKey } from '../schemas';
import type { DraftQuestion } from './builder-model';

export interface QuestionCardProps {
  question: DraftQuestion;
  index: number;
  total: number;
  error: string | null;
  perQuestionTimer: boolean;
  defaultSeconds: number;
  difficultyOn: boolean;
  aiOn: boolean;
  regenerating: boolean;
  topicOptions: { id: string; name: string }[];
  onChange: (next: DraftQuestion) => void;
  onKind: (kind: QuestionKindKey) => void;
  onMove: (delta: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onRegenerate: () => void;
}

const KIND_OPTIONS = QUESTION_KINDS_ORDER.map((k) => ({ value: k, label: QUESTION_KIND_LABELS[k] }));

/** One question in the builder (prototype `qbQuestion`). */
export function QuestionCard({
  question: q,
  index,
  total,
  error,
  perQuestionTimer,
  defaultSeconds,
  difficultyOn,
  aiOn,
  regenerating,
  topicOptions,
  onChange,
  onKind,
  onMove,
  onDuplicate,
  onDelete,
  onRegenerate,
}: QuestionCardProps) {
  const uid = useId();
  const n = index + 1;
  const set = (patch: Partial<DraftQuestion>) => onChange({ ...q, ...patch });
  const choice = q.kind === 'single' || q.kind === 'multi' || q.kind === 'true_false';
  const options = q.kind === 'true_false' ? ['True', 'False'] : q.options;

  const toggleCorrect = (oi: number, on: boolean) => {
    if (q.kind === 'multi') {
      const next = on ? [...new Set([...q.correctIndexes, oi])] : q.correctIndexes.filter((x) => x !== oi);
      set({ correctIndexes: next.sort((a, b) => a - b) });
    } else if (on) {
      set({ correctIndexes: [oi] });
    }
  };
  const removeOption = (oi: number) => {
    if (q.options.length <= 2) return;
    const nextOptions = q.options.filter((_, i) => i !== oi);
    const nextCorrect = q.correctIndexes.filter((x) => x !== oi).map((x) => (x > oi ? x - 1 : x));
    set({
      options: nextOptions,
      correctIndexes: q.kind === 'single' && nextCorrect.length === 0 ? [0] : nextCorrect,
    });
  };

  return (
    <Card
      id={`qbq-${index}`}
      padding="md"
      className={cn('grid gap-3 scroll-mt-24', error && 'border-danger')}
      aria-labelledby={`${uid}-title`}
    >
      <div className="flex flex-wrap items-end gap-2">
        <span
          id={`${uid}-title`}
          className="grid h-(--control-h) min-w-10 place-items-center rounded-sm bg-accent-soft px-2 font-mono text-small font-semibold text-accent-ink"
        >
          Q{n}
        </span>
        <div className="w-44 max-sm:w-[calc(100%-3.5rem)]">
          <Select
            aria-label={`Question ${n} type`}
            options={KIND_OPTIONS}
            value={q.kind}
            onValueChange={(v) => onKind(v as QuestionKindKey)}
          />
        </div>
        <div className="w-40">
          <NumberInput
            aria-label={`Marks for question ${n}`}
            value={q.marks}
            min={0}
            max={100}
            unit="marks"
            onValueChange={(v) => set({ marks: v ?? 0 })}
          />
        </div>
        {perQuestionTimer ? (
          <div className="w-36">
            <NumberInput
              aria-label={`Seconds for question ${n}`}
              value={q.timeLimitSec ?? null}
              placeholder={String(defaultSeconds)}
              min={5}
              max={3600}
              unit="s"
              onValueChange={(v) => set({ timeLimitSec: v })}
            />
          </div>
        ) : null}
        {difficultyOn ? (
          <DifficultyPicker
            size="sm"
            label={`Difficulty of question ${n}`}
            value={q.difficulty ?? null}
            onValueChange={(v) => set({ difficulty: v === 'mixed' ? null : v })}
          />
        ) : null}
        {topicOptions.length ? (
          <div className="w-48 max-sm:w-full">
            <Select
              aria-label={`Topic of question ${n}`}
              options={[
                { value: '__none', label: 'No topic' },
                ...topicOptions.map((t) => ({ value: t.id, label: t.name })),
              ]}
              value={q.topicId ?? '__none'}
              onValueChange={(v) => set({ topicId: v === '__none' ? null : v })}
            />
          </div>
        ) : null}
        <div className="w-44 max-sm:w-full">
          <Input
            aria-label={`Section of question ${n}`}
            value={q.section ?? ''}
            placeholder="Section (optional)"
            maxLength={120}
            onChange={(e) => set({ section: e.target.value.trim() ? e.target.value : null })}
          />
        </div>
        <span className="flex-1" />
        <div className="flex items-center gap-1">
          {aiOn ? (
            <IconButton
              label={`Write question ${n} again with AI`}
              icon={<Sparkles />}
              loading={regenerating}
              onClick={onRegenerate}
            />
          ) : null}
          <IconButton label="Move up" icon={<ArrowUp />} disabled={index === 0} onClick={() => onMove(-1)} />
          <IconButton
            label="Move down"
            icon={<ArrowDown />}
            disabled={index === total - 1}
            onClick={() => onMove(1)}
          />
          <IconButton label="Duplicate" icon={<Copy />} onClick={onDuplicate} />
          <IconButton label={`Delete question ${n}`} icon={<Trash2 />} variant="danger" onClick={onDelete} />
        </div>
      </div>

      <Field label={`Question ${n}`} hideLabel>
        <Textarea
          value={q.prompt}
          minRows={2}
          placeholder="Write the question"
          onChange={(e) => set({ prompt: e.target.value })}
        />
      </Field>

      {choice ? (
        <div className="grid gap-2" role="group" aria-label={`Options for question ${n}`}>
          <span className="text-small text-ink-3">
            {q.kind === 'multi' ? 'Tick every correct option' : 'Pick the correct option'}
          </span>
          {options.map((o, oi) => {
            const ok = q.correctIndexes.includes(oi);
            return (
              <div
                key={oi}
                className={cn(
                  'flex items-center gap-2 rounded-sm border border-line px-2 py-1',
                  ok && 'border-success bg-success-soft',
                )}
              >
                {q.kind === 'multi' ? (
                  <Checkbox
                    aria-label={`Option ${oi + 1} is correct`}
                    checked={ok}
                    onCheckedChange={(v) => toggleCorrect(oi, v === true)}
                  />
                ) : (
                  <input
                    type="radio"
                    name={`${uid}-correct`}
                    aria-label={`Option ${oi + 1} is the correct answer`}
                    checked={ok}
                    onChange={() => toggleCorrect(oi, true)}
                    className="size-[18px] shrink-0 accent-(--accent) focus-visible:focus-ring"
                  />
                )}
                {q.kind === 'true_false' ? (
                  <span className="flex-1 py-1.5 text-body">{o}</span>
                ) : (
                  <Input
                    className="flex-1"
                    aria-label={`Option ${oi + 1}`}
                    placeholder={`Option ${oi + 1}`}
                    value={o}
                    onChange={(e) => {
                      const next = [...q.options];
                      next[oi] = e.target.value;
                      set({ options: next });
                    }}
                  />
                )}
                {ok ? (
                  <span className="text-caption font-semibold text-success max-sm:sr-only">Correct</span>
                ) : null}
                {q.kind !== 'true_false' ? (
                  <IconButton
                    label={`Remove option ${oi + 1}`}
                    icon={<X />}
                    size="sm"
                    disabled={q.options.length <= 2}
                    onClick={() => removeOption(oi)}
                  />
                ) : null}
              </div>
            );
          })}
          {q.kind !== 'true_false' && q.options.length < 10 ? (
            <Button
              size="sm"
              variant="ghost"
              className="justify-self-start"
              iconLeft={<Plus />}
              onClick={() => set({ options: [...q.options, ''] })}
            >
              Add option
            </Button>
          ) : null}
        </div>
      ) : null}

      {q.kind === 'short' ? (
        <Field
          label="Accepted answers"
          hint="Press Enter after each. Not case sensitive; extra spaces are ignored."
        >
          <TagInput
            value={q.acceptedAnswers}
            onValueChange={(v) => set({ acceptedAnswers: v })}
            placeholder="e.g. visited set"
            maxTags={20}
          />
        </Field>
      ) : null}

      {q.kind === 'numeric' ? (
        <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
          <Field label="Correct number" required>
            <NumberInput
              value={q.numericAnswer ?? null}
              step={0.01}
              precision={6}
              hideSteppers
              onValueChange={(v) => set({ numericAnswer: v })}
            />
          </Field>
          <Field
            label="Allowed difference"
            info="Answers within this much of the correct number count as right. 0 means exact."
          >
            <NumberInput
              value={q.tolerance}
              min={0}
              step={0.01}
              precision={6}
              hideSteppers
              onValueChange={(v) => set({ tolerance: v ?? 0 })}
            />
          </Field>
        </div>
      ) : null}

      {q.kind === 'long' ? (
        <p className="rounded-sm bg-surface-2 px-3 py-2 text-small text-ink-2">
          Students write their answer. You mark it in <span className="font-semibold">Work to grade</span>;
          the score shows once you have.
        </p>
      ) : null}

      <Field label={q.kind === 'long' ? 'Model answer or marking notes' : 'Explanation'} hideLabel>
        <Input
          value={q.explanation ?? ''}
          placeholder={
            q.kind === 'long'
              ? 'Model answer, shown with the results (optional)'
              : 'Explanation shown after submitting (optional)'
          }
          onChange={(e) => set({ explanation: e.target.value })}
        />
      </Field>

      {error ? (
        <p role="alert" className="text-small font-medium text-danger">
          {error}
        </p>
      ) : null}
    </Card>
  );
}
