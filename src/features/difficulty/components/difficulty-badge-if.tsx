import { DifficultyBadge } from '@/components/ui/difficulty-badge';
import { levelOf } from '../lib';

/** A difficulty badge that renders nothing when the feature is off or no level is set. Server-safe. */
export function DifficultyBadgeIf({
  enabled,
  level,
  compact,
}: {
  enabled: boolean;
  level: string | null | undefined;
  compact?: boolean;
}) {
  const l = levelOf(level);
  if (!enabled || !l) return null;
  return <DifficultyBadge level={l} compact={compact} />;
}
