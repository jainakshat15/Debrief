'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Save } from 'lucide-react';
import { Alert, Button, ConfirmDialog } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureKey } from '@/lib/features/keys';
import { saveFeaturesAction } from '../../actions/account';
import type { FeaturePickerData } from '../../server/account';
import { FeaturePicker, PriceSummary, usePickerState } from '../features/feature-picker';

/** Settings → Features: same picker as onboarding, with a confirm when switching off features students use. */
export function FeatureSettings({
  data,
  workspaceName,
  blocked,
}: {
  data: FeaturePickerData;
  workspaceName: string;
  blocked: FeatureKey[];
}) {
  const router = useRouter();
  const { state, toggle, reset, initial } = usePickerState(data);
  const [confirming, setConfirming] = useState(false);
  const save = useAction(saveFeaturesAction, {
    onSuccess: (res) => {
      toast.success(
        res.removed.length || res.added.length
          ? `Features saved: ${res.added.length} on, ${res.removed.length} off`
          : 'Features saved',
      );
      router.refresh();
    },
  });
  const removed = initial.filter((k) => !state.selection.includes(k));
  const added = state.selection.filter((k) => !initial.includes(k));
  const dirty = removed.length > 0 || added.length > 0;
  const studentLoses = removed.filter((k) => FEATURE_CATALOG[k].studentFacing);

  const submit = () => save.execute({ features: state.selection, confirmed: true });

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="grid content-start gap-5">
        {blocked.length > 0 && (
          <Alert tone="info" title={`${workspaceName} limits some features`}>
            Your institute doesn’t allow {blocked.map((k) => FEATURE_CATALOG[k].name).join(', ')} in its
            classes. You can still use them in your personal workspace.
          </Alert>
        )}
        <FeaturePicker data={data} state={state} onToggle={toggle} disabled={save.isPending} twoColumn />
      </div>
      <aside className="min-w-0">
        <PriceSummary
          data={data}
          selection={state.selection}
          footer={
            <div className="grid gap-2">
              <Button
                variant="primary"
                iconLeft={<Save />}
                fullWidth
                disabled={!dirty}
                loading={save.isPending}
                onClick={() => (removed.length ? setConfirming(true) : void submit())}
              >
                Save features
              </Button>
              {dirty && (
                <Button variant="ghost" fullWidth onClick={reset}>
                  Undo changes
                </Button>
              )}
            </div>
          }
        />
      </aside>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        tone="danger"
        title={`Turn off ${removed.length} feature${removed.length === 1 ? '' : 's'}?`}
        description={
          <span className="grid gap-2">
            <span>
              {removed.map((k) => FEATURE_CATALOG[k].name).join(', ')} will stop working right away. Your data
              is kept, and everything comes back if you turn them on again.
            </span>
            {studentLoses.length > 0 && (
              <span>
                Your students lose:{' '}
                {studentLoses
                  .map((k) => FEATURE_CATALOG[k].studentBenefit ?? FEATURE_CATALOG[k].name)
                  .join(' ')}
              </span>
            )}
          </span>
        }
        confirmLabel="Turn off and save"
        onConfirm={async () => {
          const res = await submit();
          if (!res.ok) throw new Error(res.error.message);
        }}
      />
    </div>
  );
}
