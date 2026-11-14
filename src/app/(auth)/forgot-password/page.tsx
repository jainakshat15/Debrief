import type { Metadata } from 'next';
import { AuthLayout } from '@/components/shell';
import { Link } from '@/components/ui';
import { ForgotPasswordForm } from '@/features/_platform/components/auth/password-forms';

export const metadata: Metadata = { title: 'Reset your password' };

export default function ForgotPasswordPage() {
  return (
    <AuthLayout
      title="Reset your password"
      description="Enter your email and we’ll send you a link to choose a new password."
      footer={
        <>
          Remembered it? <Link href="/sign-in">Sign in</Link>
        </>
      }
    >
      <ForgotPasswordForm />
    </AuthLayout>
  );
}
