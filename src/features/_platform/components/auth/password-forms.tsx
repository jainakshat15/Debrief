'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { MailCheck } from 'lucide-react';
import { z } from 'zod';
import {
  Button,
  Callout,
  Form,
  FormActions,
  FormError,
  FormField,
  FormSubmit,
  Input,
  applyServerErrors,
  useZodForm,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { requestPasswordReset, resetPassword, sendVerificationEmail } from '@/lib/auth/client';

const forgotSchema = z.object({ email: z.email('Enter a valid email address') });

export function ForgotPasswordForm() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useZodForm(forgotSchema, { defaultValues: { email: '' } });
  if (sentTo) {
    return (
      <Callout tone="note" icon={<MailCheck />} title="Check your email">
        If an account exists for <strong>{sentTo}</strong>, we sent a link to choose a new password. It
        expires in an hour.
      </Callout>
    );
  }
  return (
    <Form
      form={form}
      className="grid gap-4"
      onSubmit={async ({ email }) => {
        const { error } = await requestPasswordReset({ email, redirectTo: '/reset-password' });
        if (error && error.status === 429) {
          applyServerErrors(form, undefined, 'Too many attempts. Wait a minute and try again.');
          return;
        }
        // Same answer whether or not the account exists (no account probing).
        setSentTo(email);
      }}
    >
      <FormError />
      <FormField control={form.control} name="email" label="Email">
        {(field) => <Input {...field} type="email" autoComplete="email" inputMode="email" />}
      </FormField>
      <FormActions>
        <FormSubmit fullWidth>Send reset link</FormSubmit>
      </FormActions>
    </Form>
  );
}

const resetSchema = z
  .object({
    password: z.string().min(8, 'Use at least 8 characters').max(128, 'Too long'),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'The passwords don’t match' });

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const form = useZodForm(resetSchema, { defaultValues: { password: '', confirm: '' } });
  return (
    <Form
      form={form}
      className="grid gap-4"
      onSubmit={async ({ password }) => {
        const { error } = await resetPassword({ newPassword: password, token });
        if (error) {
          applyServerErrors(
            form,
            undefined,
            error.code === 'INVALID_TOKEN' || error.status === 400
              ? 'This reset link has expired or was already used. Ask for a new one.'
              : (error.message ?? 'Couldn’t change your password. Try again.'),
          );
          return;
        }
        toast.success('Password changed. Sign in with your new password.');
        router.replace('/sign-in');
      }}
    >
      <FormError />
      <FormField control={form.control} name="password" label="New password" hint="At least 8 characters">
        {(field) => <Input {...field} type="password" autoComplete="new-password" />}
      </FormField>
      <FormField control={form.control} name="confirm" label="Type it again">
        {(field) => <Input {...field} type="password" autoComplete="new-password" />}
      </FormField>
      <FormActions>
        <FormSubmit fullWidth>Change password</FormSubmit>
      </FormActions>
    </Form>
  );
}

export function ResendVerification({ email }: { email: string }) {
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="secondary"
      fullWidth
      loading={pending}
      onClick={async () => {
        setPending(true);
        const { error } = await sendVerificationEmail({ email, callbackURL: '/continue' });
        setPending(false);
        if (error)
          toast.error(
            error.status === 429
              ? 'Too many attempts. Wait a minute.'
              : 'Couldn’t send the email. Try again.',
          );
        else toast.success(`Sent a new link to ${email}`);
      }}
    >
      Send the link again
    </Button>
  );
}
