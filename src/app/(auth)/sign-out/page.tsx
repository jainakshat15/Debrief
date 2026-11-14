import type { Metadata } from 'next';
import { AuthLayout } from '@/components/shell';
import { SignOutNow } from '@/features/_platform/components/auth/sign-out-now';

export const metadata: Metadata = { title: 'Signing out' };

export default function SignOutPage() {
  return (
    <AuthLayout title="Signing you out" description="One moment…">
      <SignOutNow />
    </AuthLayout>
  );
}
