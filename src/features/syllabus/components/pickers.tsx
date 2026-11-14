'use client';

import { Check, Plus } from 'lucide-react';
import { Chip, Field, Select } from '@/components/ui';

/**
 * Syllabus pickers for any feature's forms. Load the data on the server with `getSyllabusPickerData(ctx)` (from
 * `@/features/syllabus`) and pass `subjects` in. Both are controlled components.
 */

export interface PickerSubject {
  id: string;
  name: string;
  chapters: { id: string; name: string; topics: { id: string; name: string }[] }[];
}

export interface SubjectChapterValue {
  subjectId: string | null;
  chapterId: string | null;
}

const NONE = '__none';

/** Subject → chapter, two selects side by side (stacked on phones). Subjects linked to `preferredSubjectIds` first. */
export function SubjectChapterPicker({
  subjects,
  value,
  onValueChange,
  preferredSubjectIds = [],
  errors,
  disabled,
}: {
  subjects: readonly PickerSubject[];
  value: SubjectChapterValue;
  onValueChange: (value: SubjectChapterValue) => void;
  preferredSubjectIds?: readonly string[];
  errors?: { subjectId?: string; chapterId?: string };
  disabled?: boolean;
}) {
  const preferred = new Set(preferredSubjectIds);
  const ordered = [...subjects].sort((a, b) => Number(preferred.has(b.id)) - Number(preferred.has(a.id)));
  const subject = subjects.find((s) => s.id === value.subjectId);
  return (
    <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
      <Field label="Subject" optional error={errors?.subjectId}>
        <Select
          disabled={disabled}
          value={value.subjectId ?? NONE}
          onValueChange={(v) => onValueChange({ subjectId: v === NONE ? null : v, chapterId: null })}
          options={[
            { value: NONE, label: 'No subject' },
            ...ordered.map((s) => ({
              value: s.id,
              label: s.name,
              description: preferred.has(s.id) ? 'Studied by this batch' : undefined,
            })),
          ]}
        />
      </Field>
      <Field label="Chapter" optional error={errors?.chapterId}>
        <Select
          disabled={disabled || !subject}
          placeholder={subject ? 'Choose a chapter' : 'Pick a subject first'}
          value={value.chapterId ?? (subject ? NONE : undefined)}
          onValueChange={(v) =>
            onValueChange({ subjectId: value.subjectId, chapterId: v === NONE ? null : v })
          }
          options={[
            { value: NONE, label: 'No chapter' },
            ...(subject?.chapters ?? []).map((c) => ({ value: c.id, label: c.name })),
          ]}
        />
      </Field>
    </div>
  );
}

/** Topics of one chapter as toggle chips. */
export function TopicPicker({
  topics,
  value,
  onValueChange,
  label = 'Topics you plan to cover',
  hint,
  error,
}: {
  topics: readonly { id: string; name: string }[];
  value: readonly string[];
  onValueChange: (ids: string[]) => void;
  label?: string;
  hint?: string;
  error?: string;
}) {
  if (topics.length === 0) return null;
  const on = new Set(value);
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-small font-semibold text-ink">
        {label} <span className="font-normal text-ink-3">(optional)</span>
      </legend>
      {hint && <p className="text-caption text-ink-3">{hint}</p>}
      <div className="flex flex-wrap gap-1.5">
        {topics.map((t) => (
          <Chip
            key={t.id}
            selected={on.has(t.id)}
            icon={on.has(t.id) ? <Check aria-hidden /> : <Plus aria-hidden />}
            onClick={() => onValueChange(on.has(t.id) ? value.filter((x) => x !== t.id) : [...value, t.id])}
          >
            {t.name}
          </Chip>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-caption text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}
