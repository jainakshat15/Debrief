'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui';
import { ProfileForm, type ProfileValues } from '../profile/profile-form';

export function ProfileSettings({ initial }: { initial: ProfileValues }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <div className="grid max-w-3xl gap-5">
      <ProfileForm
        id="settings-profile"
        initial={initial}
        onPendingChange={setPending}
        onSaved={() => router.refresh()}
      />
      <div className="flex justify-end border-t border-line pt-4">
        <Button type="submit" form="settings-profile" variant="primary" loading={pending}>
          Save profile
        </Button>
      </div>
    </div>
  );
}
