'use client';

import { useRouter } from 'next/navigation';
import { LogOut, PowerOff } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, ConfirmDialog, Link, ThemeSwitch } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { authClient } from '@/lib/auth/client';
import { CONTACT_EMAIL } from '@/lib/contact';
import { saveFeaturesAction } from '../../actions/account';

/** Account settings and the actions that are hard to undo. */
export function AccountAndDanger({ email, featureCount }: { email: string; featureCount: number }) {
  const router = useRouter();
  const turnOff = useAction(saveFeaturesAction, { silent: true });
  return (
    <div className="grid max-w-3xl gap-5">
      <Card>
        <CardHeader title="Appearance" description="Light, dark or the same as your device." />
        <CardBody>
          <ThemeSwitch variant="segmented" showLabels />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Sign-in" description={`You sign in as ${email}.`} />
        <CardBody className="flex flex-wrap gap-2">
          <Button asChild variant="secondary">
            <Link href="/forgot-password" variant="plain">
              Change password
            </Link>
          </Button>
          <ConfirmDialog
            trigger={
              <Button variant="secondary" iconLeft={<LogOut />}>
                Sign out on other devices
              </Button>
            }
            title="Sign out on your other devices?"
            description="Phones and computers where you’re signed in will need your password again. This device stays signed in."
            confirmLabel="Sign out other devices"
            onConfirm={async () => {
              const { error } = await authClient.revokeOtherSessions();
              if (error) throw new Error('Couldn’t sign out other devices. Try again.');
              toast.success('Signed out on other devices');
            }}
          />
        </CardBody>
      </Card>
      <Card className="border-danger/40">
        <CardHeader title="Danger zone" description="These changes affect your students straight away." />
        <CardBody className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-prose text-small text-ink-2">
              Turn off every feature ({featureCount} on now). Your classes, content and marks are kept.
            </p>
            <ConfirmDialog
              trigger={
                <Button variant="danger-ghost" iconLeft={<PowerOff />} disabled={featureCount === 0}>
                  Turn off all features
                </Button>
              }
              tone="danger"
              title="Turn off all features?"
              description="Students lose access to everything except their account until you turn features on again. Nothing is deleted."
              confirmLabel="Turn off all features"
              onConfirm={async () => {
                const res = await turnOff.execute({ features: [], confirmed: true });
                if (!res.ok) throw new Error(res.error.message);
                toast.success('All features turned off');
                router.refresh();
              }}
            />
          </div>
          <p className="text-small text-ink-3">
            To delete your account and all its data, email{' '}
            <Link href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</Link> from {email}. We confirm before anything
            is removed.
          </p>
        </CardBody>
      </Card>
    </div>
  );
}
