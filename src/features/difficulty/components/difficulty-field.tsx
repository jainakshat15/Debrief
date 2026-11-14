'use client';

import type { ReactNode } from 'react';
import { DifficultyPicker, Fieldset, InfoTip } from '@/components/ui';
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
  if (!enabled) return null;
  return (
    <Fieldset
      className={className}
      hideLegend={hideLegend}
      legend={
        <span className="inline-flex items-center gap-1">
          {label}
          {info ? <InfoTip label={`About ${label.toLowerCase()}`}>{info}</InfoTip> : null}
        </span>
      }
      hint={hint}
      error={error}
    >
      <DifficultyPicker
        value={value}
        onValueChange={onValueChange}
        allowMixed={allowMixed}
        size={size}
        label={label}
        disabled={disabled}
      />
    </Fieldset>
  );
}
