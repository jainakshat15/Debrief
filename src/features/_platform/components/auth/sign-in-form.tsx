'use client';

import { useRouter } from 'next/navigation';
import { z } from 'zod';
import {
  Form,
  FormActions,
  FormError,
  FormField,
  FormSubmit,
  Input,
  Link,
  applyServerErrors,
  useZodForm,
} from '@/components/ui';
import { signIn } from '@/lib/auth/client';
import { safeNext } from './safe-next';

const schema = z.object({
  email: z.email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});

export function SignInForm({ next }: { next: string | null }) {
  const router = useRouter();
  const form = useZodForm(schema, { defaultValues: { email: '', password: '' } });
  return (
    <Form
      form={form}
      className="grid gap-4"
      onSubmit={async (values) => {
        const target = safeNext(next) ?? '/continue';
        const { error } = await signIn.email({ email: values.email, password: values.password });
        if (error) {
          if (error.status === 403) {
            router.push(`/verify-email?email=${encodeURIComponent(values.email)}`);
            return;
          }
          const message =
            error.status === 401 || error.code === 'INVALID_EMAIL_OR_PASSWORD'
              ? 'That email and password don’t match. Check them and try again.'
              : error.status === 429
                ? 'Too many attempts. Wait a minute and try again.'
                : (error.message ?? 'Couldn’t sign you in. Try again.');
          applyServerErrors(form, undefined, message);
          return;
        }
        router.replace(target);
        router.refresh();
      }}
    >
      <FormError />
      <FormField control={form.control} name="email" label="Email">
        {(field) => (
          <Input
            {...field}
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder="you@school.edu"
          />
        )}
      </FormField>
      <FormField
        control={form.control}
        name="password"
        label="Password"
        hint={
          <Link href="/forgot-password" variant="muted">
            Forgot your password?
          </Link>
        }
      >
        {(field) => <Input {...field} type="password" autoComplete="current-password" />}
      </FormField>
      <FormActions>
        <FormSubmit fullWidth>Sign in</FormSubmit>
      </FormActions>
    </Form>
  );
}
