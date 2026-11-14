'use client';

import { Alert, Badge, RadioGroup, RadioGroupItem } from '@/components/ui';

export interface TierOption {
  key: string;
  label: string;
  description: string;
  rank: number;
}

const COST_HINT = ['', 'Lowest cost', 'Moderate cost', 'Highest cost'];

export function costHint(rank: number, maxRank: number): string {
  if (maxRank <= 3) return COST_HINT[rank] ?? '';
  return rank === 1 ? 'Lowest cost' : rank === maxRank ? 'Highest cost' : 'Moderate cost';
}

export interface AiTierPickerProps {
  tiers: TierOption[];
  value: string;
  onChange: (key: string) => void;
  /** The workspace's cap (label), when one is set. */
  capLabel?: string | null;
  capRank?: number | null;
  disabled?: boolean;
}

/** Pick the AI model quality: economy / standard / premium (admin can add more). */
export function AiTierPicker({ tiers, value, onChange, capLabel, capRank, disabled }: AiTierPickerProps) {
  const maxRank = Math.max(...tiers.map((t) => t.rank), 1);
  return (
    <div className="grid gap-3">
      <RadioGroup
        variant="card"
        value={value}
        onValueChange={onChange}
        aria-label="AI quality"
        disabled={disabled}
      >
        {tiers.map((t) => (
          <RadioGroupItem
            key={t.key}
            value={t.key}
            variant="card"
            data-testid={`tier-${t.key}`}
            label={
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{t.label}</span>
                {t.key === 'standard' && <Badge tone="accent">Recommended</Badge>}
                <Badge tone="neutral" variant="outline">
                  {costHint(t.rank, maxRank)}
                </Badge>
              </span>
            }
            description={t.description}
          />
        ))}
      </RadioGroup>
      {capLabel && capRank !== null && capRank !== undefined && (
        <Alert tone="info" title={`Your institute uses up to ${capLabel}`}>
          In institute classes, AI uses {capLabel} even if you pick a higher tier. Your choice applies in your
          personal workspace.
        </Alert>
      )}
    </div>
  );
}
