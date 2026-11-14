'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { saveAiTierAction } from '../../actions/account';
import { AiTierPicker, type TierOption } from '../features/ai-tier-picker';

export function AiTierSettings({
  tiers,
  current,
  cap,
}: {
  tiers: TierOption[];
  current: string;
  cap: { label: string; rank: number } | null;
}) {
  const router = useRouter();
  const [tier, setTier] = useState(current);
  const save = useAction(saveAiTierAction, {
    onSuccess: (d) => {
      toast.success(`AI quality set to ${d.label}`);
      router.refresh();
    },
  });
  return (
    <div className="grid max-w-2xl gap-4">
      <AiTierPicker tiers={tiers} value={tier} onChange={setTier} capLabel={cap?.label} capRank={cap?.rank} />
      <div className="flex justify-end">
        <Button
          variant="primary"
          disabled={tier === current}
          loading={save.isPending}
          onClick={() => save.execute({ tier })}
        >
          Save AI quality
        </Button>
      </div>
    </div>
  );
}
