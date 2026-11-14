import { DifficultyBadge } from '@/components/ui/difficulty-badge';
import { ProgressBar } from '@/components/ui/progress-bar';
import { DIFFICULTY_LABELS, DIFFICULTY_LEVELS, hasScores, pct, type ScoresByDifficulty } from '../lib';

export interface ScoreByDifficultyProps {
  scores: ScoresByDifficulty | null | undefined;
  /** Pass `isEnabled(ctx, 'difficulty')`: renders nothing when the feature is off. */
  enabled: boolean;
  className?: string;
}

/**
 * "Score by difficulty": one row per level with the share of questions answered right. Server-safe (no hooks).
 * Renders nothing when difficulty is off or there is nothing scored yet.
 */
export function ScoreByDifficulty({ scores, enabled, className }: ScoreByDifficultyProps) {
  if (!enabled || !scores || !hasScores(scores)) return null;
  return (
    <ul className={['flex flex-col gap-3', className].filter(Boolean).join(' ')} aria-label="Score by difficulty">
      {DIFFICULTY_LEVELS.map((level) => {
        const s = scores[level];
        if (!s || s.total === 0) return null;
        const p = pct(s);
        return (
          <li key={level} className="grid grid-cols-[96px_1fr_auto] items-center gap-3">
            <DifficultyBadge level={level} />
            <ProgressBar
              label={`${DIFFICULTY_LABELS[level]} questions right`}
              hideLabel
              value={p}
              tone={p >= 70 ? 'success' : p >= 40 ? 'warning' : 'danger'}
              valueText={`${s.right} of ${s.total} right`}
            />
            <span className="text-small text-ink-2 tabular font-mono">
              {p}% <span className="text-ink-3">· {s.right}/{s.total}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
