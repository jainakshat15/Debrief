'use client';

import { useId, type ReactNode } from 'react';
// Import the picker's own module (not the `@/components/ui` barrel): this file is re-exported from the difficulty
// index, which server code (jobs, seed, worker) loads outside Next, where module-level React contexts don't exist.
import { DifficultyPicker } from '@/components/ui/difficulty-badge';
import type { DifficultyChoice } from '../lib';

export interface DifficultyFieldProps {
  /** Pass whether `difficulty` is on for the teacher. When false the field renders nothing (stored values are kept). */
  enabled: boolean;
  value: DifficultyChoice | null;
  onValueChange: (value: DifficultyChoice) => void;
  /** Offer "Mixed" (spread from easy to hard) — for AI generation of quizzes. */
  allowMixed?: boolean;
  label?: string;
  hint?: ReactNode;
  /** Extra node after the label, e.g. an `<InfoTip>`. */
  info?: ReactNode;
  error?: ReactNode;
  size?: 'sm' | 'md';
  disabled?: boolean;
  hideLegend?: boolean;
  className?: string;
}

/**
 * Labelled Easy · Medium · Hard picker (exported for assignments and every content form). Invisible when the
 * `difficulty` feature is off.
 *
 *   <DifficultyField enabled={difficultyOn} value={level} onValueChange={setLevel} />
 */
export function DifficultyField({
  enabled,
  value,
  onValueChange,
  allowMixed = false,
  label = 'Difficulty',
  hint,
  info,
  error,
  size = 'md',
  disabled,
  hideLegend,
  className,
}: DifficultyFieldProps) {
  const id = useId();
  if (!enabled) return null;
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;
  return (
    <fieldset
      aria-describedby={describedBy}
      aria-invalid={error ? true : undefined}
      className={['m-0 grid min-w-0 gap-2 border-0 p-0', className].filter(Boolean).join(' ')}
    >
      <legend className={hideLegend ? 'sr-only' : 'mb-1 p-0 text-small font-semibold text-ink-2'}>
        <span className="inline-flex items-center gap-1">
          {label}
          {info}
        </span>
      </legend>
      {hint ? (
        <p id={`${id}-hint`} className="text-caption text-ink-3">
          {hint}
        </p>
      ) : null}
      <DifficultyPicker
        value={value}
        onValueChange={onValueChange}
        allowMixed={allowMixed}
        size={size}
        label={label}
        disabled={disabled}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-caption text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
