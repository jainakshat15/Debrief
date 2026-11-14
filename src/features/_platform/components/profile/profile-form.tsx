'use client';

import { useMemo, useState } from 'react';
import { Chip, Combobox, Field, Fieldset, Input, Select, TagInput } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { saveProfileAction } from '../../actions/account';
import { EXAMS, INSTITUTION_KINDS, TEACHER_ROLES } from '../../schemas';

/** Subject suggestions per board/exam (from the prototype's onboarding). */
const SUBJECTS_BY_EXAM: Record<string, string[]> = {
  NEET: ['Biology', 'Physics', 'Chemistry'],
  JEE: ['Physics', 'Chemistry', 'Mathematics'],
  CUET: ['English', 'Mathematics', 'Economics', 'General test'],
  SAT: ['SAT Math', 'Reading and Writing'],
  CBSE: ['Mathematics', 'Science', 'English', 'Social Science'],
  ICSE: ['Mathematics', 'Physics', 'Chemistry', 'Biology', 'English'],
  'State board': ['Mathematics', 'Science', 'English'],
  IB: ['English', 'Mathematics', 'Biology', 'History'],
  IGCSE: ['Mathematics', 'English', 'Physics', 'Chemistry'],
  University: ['Computer Science', 'Economics', 'Statistics'],
  'Placement prep': ['Data Structures & Algorithms', 'Aptitude', 'Interview skills'],
};
const DEFAULT_SUBJECTS = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'English',
  'Computer Science',
  'Economics',
];

export interface ProfileValues {
  name: string;
  title: string;
  subjects: string[];
  exams: string[];
  institutionKind: string;
  timeZone: string;
}

function timeZones(current: string): { value: string; label: string }[] {
  let zones: string[] = [];
  try {
    zones = Intl.supportedValuesOf('timeZone');
  } catch {
    zones = ['Asia/Kolkata', 'UTC'];
  }
  if (!zones.includes(current)) zones = [current, ...zones];
  return zones.map((z) => ({ value: z, label: z.replaceAll('_', ' ') }));
}

export interface ProfileFormProps {
  id: string;
  initial: ProfileValues;
  onboarding?: boolean;
  onSaved?: () => void;
  /** Called with the pending state so an outside submit button can show a spinner. */
  onPendingChange?: (pending: boolean) => void;
}

/** About you: name, role, institution type, boards/exams, subjects, time zone. Submit with a button `form={id}`. */
export function ProfileForm({ id, initial, onboarding = false, onSaved, onPendingChange }: ProfileFormProps) {
  const [values, setValues] = useState<ProfileValues>(initial);
  const zones = useMemo(() => timeZones(initial.timeZone), [initial.timeZone]);
  const { execute, fieldErrors } = useAction(saveProfileAction, {
    onSuccess: () => {
      if (!onboarding) toast.success('Profile saved');
      onSaved?.();
    },
  });
  const set = <K extends keyof ProfileValues>(key: K, v: ProfileValues[K]) =>
    setValues((p) => ({ ...p, [key]: v }));
  const toggleIn = (key: 'exams' | 'subjects', item: string) =>
    setValues((p) => ({
      ...p,
      [key]: p[key].includes(item) ? p[key].filter((x) => x !== item) : [...p[key], item],
    }));
  const suggestions = [...new Set(values.exams.flatMap((e) => SUBJECTS_BY_EXAM[e] ?? []))];
  const subjectIdeas = (suggestions.length ? suggestions : DEFAULT_SUBJECTS).filter(
    (s) => !values.subjects.includes(s),
  );
  const err = (k: string) => fieldErrors?.[k]?.[0];

  return (
    <form
      id={id}
      noValidate
      className="grid gap-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!values.name.trim()) {
          toast.error('Add your name to continue');
          return;
        }
        onPendingChange?.(true);
        await execute({
          name: values.name,
          title: values.title,
          subjects: values.subjects,
          exams: values.exams,
          institutionKind: values.institutionKind,
          timeZone: values.timeZone,
          onboarding,
        });
        onPendingChange?.(false);
      }}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Your name" required error={err('name')}>
          <Input
            value={values.name}
            onChange={(e) => set('name', e.target.value)}
            autoComplete="name"
            placeholder="e.g. Nisha Kapoor"
          />
        </Field>
        <Field label="Your role" optional>
          <Select
            value={values.title || undefined}
            onValueChange={(v) => set('title', v)}
            options={[
              ...TEACHER_ROLES,
              ...(values.title && !(TEACHER_ROLES as readonly string[]).includes(values.title)
                ? [values.title]
                : []),
            ].map((r) => ({ value: r, label: r }))}
            placeholder="Choose your role"
          />
        </Field>
      </div>
      <Fieldset legend="Type of institution" hint="Helps Debrief word summaries for your students.">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Type of institution">
          {INSTITUTION_KINDS.map((k) => (
            <Chip
              key={k}
              selected={values.institutionKind === k}
              onClick={() => set('institutionKind', values.institutionKind === k ? '' : k)}
            >
              {k}
            </Chip>
          ))}
        </div>
      </Fieldset>
      <Fieldset legend="Board or exam you teach for" hint="Pick any that apply.">
        <div className="flex flex-wrap gap-2">
          {[...EXAMS, ...values.exams.filter((x) => !(EXAMS as readonly string[]).includes(x))].map((x) => (
            <Chip key={x} selected={values.exams.includes(x)} onClick={() => toggleIn('exams', x)}>
              {x}
            </Chip>
          ))}
        </div>
        <Input
          className="mt-2"
          aria-label="Other boards or exams"
          placeholder="Anything else? e.g. Olympiad, GMAT (separate with commas, press Enter)"
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const extra = e.currentTarget.value
              .split(/[,;]/)
              .map((x) => x.trim())
              .filter(Boolean);
            if (!extra.length) return;
            setValues((p) => ({ ...p, exams: [...new Set([...p.exams, ...extra])].slice(0, 20) }));
            e.currentTarget.value = '';
          }}
        />
      </Fieldset>
      <Field
        label="Subjects you teach"
        hint="Type a subject and press Enter, or pick a suggestion."
        error={err('subjects')}
      >
        <TagInput
          value={values.subjects}
          onValueChange={(v) => set('subjects', v)}
          maxTags={12}
          placeholder="e.g. Organic Chemistry"
        />
      </Field>
      {subjectIdeas.length > 0 && (
        <div className="-mt-2 flex flex-wrap items-center gap-2">
          <span className="text-caption text-ink-3">Suggested:</span>
          {subjectIdeas.slice(0, 8).map((s) => (
            <Chip key={s} onClick={() => toggleIn('subjects', s)}>
              + {s}
            </Chip>
          ))}
        </div>
      )}
      <Field
        label="Time zone"
        info="Class times, due dates and reminders use this time zone."
        error={err('timeZone')}
      >
        <Combobox
          options={zones}
          value={values.timeZone}
          onValueChange={(v) => v && set('timeZone', v)}
          clearable={false}
          searchPlaceholder="Search time zones"
        />
      </Field>
    </form>
  );
}
