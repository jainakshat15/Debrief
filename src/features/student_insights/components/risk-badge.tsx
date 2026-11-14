import type { FlagReason } from '@/db/schema/insights';
import { Badge, type Tone } from '@/components/ui';

/** Risk score → label and tone, as on the prototype dashboard: ≥5 far behind, ≥3 falling behind. */
export function riskLevel(score: number): { label: string; tone: Tone } {
  if (score >= 5) return { label: 'Far behind', tone: 'danger' };
  if (score >= 3) return { label: 'Falling behind', tone: 'warning' };
  return { label: 'Keep an eye on', tone: 'neutral' };
}

export function reasonsText(reasons: readonly FlagReason[]): string {
  return reasons.map((r) => r.text).join(' · ');
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

export function RiskBadge({ score, dismissed = false }: { score: number; dismissed?: boolean }) {
  if (dismissed) {
    return (
      <Badge tone="neutral" variant="outline">
        Dismissed
      </Badge>
    );
  }
  const level = riskLevel(score);
  return (
    <Badge tone={level.tone} dot>
      {level.label}
    </Badge>
  );
}
