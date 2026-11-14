'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { signOut } from '@/lib/auth/client';
import { acceptInviteAction } from '../../actions/institute';

export function AcceptInviteButton({ token, label }: { token: string; label: string }) {
  const router = useRouter();
  const { execute, isPending, error } = useAction(acceptInviteAction, {
    silent: true,
    onSuccess: (data) => {
      toast.success(
        data.alreadyMember
          ? `You’re already in ${data.batchName ?? data.orgName}`
          : `Welcome to ${data.batchName ?? data.orgName}`,
      );
      router.replace(data.redirectTo);
      router.refresh();
    },
  });
  return (
    <div className="grid gap-3">
      {error && (
        <Alert tone="danger" title="Couldn’t accept the invite">
          {error.message}
        </Alert>
      )}
      <Button variant="primary" size="lg" fullWidth loading={isPending} onClick={() => execute({ token })}>
        {label}
      </Button>
    </div>
  );
}

/** Signs out and comes back to the same invite (to accept it with another account). */
export function SwitchAccountButton({
  returnTo,
  label = 'Use another account',
}: {
  returnTo: string;
  label?: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="ghost"
      fullWidth
      loading={pending}
      onClick={async () => {
        setPending(true);
        await signOut();
        router.replace(`/sign-in?next=${encodeURIComponent(returnTo)}`);
        router.refresh();
      }}
    >
      {label}
    </Button>
  );
}
