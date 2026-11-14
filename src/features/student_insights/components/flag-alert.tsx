'use client';

import { BellOff, ChevronDown, RotateCcw } from 'lucide-react';
import type { FlagReason } from '@/db/schema/insights';
import {
  Alert,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { dismissFlagAction, reopenFlagAction } from '../actions';
import { SNOOZE_OPTIONS } from '../schemas';
import { riskLevel } from './risk-badge';

/** The falling-behind flag on a profile: why, plus Dismiss (snooze) or Reopen. */
export function FlagAlert({
  flagId,
  status,
  riskScore,
  reasons,
  firstName,
  snoozedUntil,
}: {
  flagId: string;
  status: 'open' | 'dismissed';
  riskScore: number;
  reasons: FlagReason[];
  firstName: string;
  snoozedUntil: string | null;
}) {
  const dismiss = useAction(dismissFlagAction);
  const reopen = useAction(reopenFlagAction, { onSuccess: () => toast.success('Flag reopened') });

  async function snooze(days: number | null) {
    const res = await dismiss.execute({ flagId, snoozeDays: days });
    if (res.ok) {
      toast.success(days ? `Hidden for ${days} days` : `Hidden until ${firstName} is back on track`);
    }
  }

  if (status === 'dismissed') {
    return (
      <Alert
        tone="info"
        icon={<BellOff />}
        title={`You dismissed the falling-behind flag for ${firstName}`}
        action={
          <Button
            size="sm"
            iconLeft={<RotateCcw />}
            loading={reopen.isPending}
            onClick={() => void reopen.execute({ flagId })}
          >
            Reopen
          </Button>
        }
      >
        {snoozedUntil
          ? `It comes back on ${snoozedUntil} if ${firstName} is still behind.`
          : `It stays hidden until ${firstName} is back on track.`}{' '}
        Still true: {reasons.map((r) => r.text).join(' · ')}.
      </Alert>
    );
  }

  const level = riskLevel(riskScore);
  return (
    <Alert
      tone={level.tone === 'danger' ? 'danger' : 'warning'}
      title={`${level.label}: ${firstName} needs attention`}
      action={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" iconRight={<ChevronDown />} loading={dismiss.isPending}>
              Dismiss
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Hide this flag</DropdownMenuLabel>
            {SNOOZE_OPTIONS.map((d) => (
              <DropdownMenuItem key={d} onSelect={() => void snooze(d)}>
                For {d} days
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem onSelect={() => void snooze(null)}>Until they’re back on track</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    >
      <ul className="grid gap-0.5">
        {reasons.map((r) => (
          <li key={r.rule}>{r.text}</li>
        ))}
      </ul>
    </Alert>
  );
}
