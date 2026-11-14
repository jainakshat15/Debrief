'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { GraduationCap, MailCheck, Presentation } from 'lucide-react';
import { z } from 'zod';
import {
  Callout,
  Form,
  FormActions,
  FormError,
  FormField,
  FormSubmit,
  Fieldset,
  Input,
  RadioGroup,
  RadioGroupItem,
  applyServerErrors,
  useZodForm,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { signUp } from '@/lib/auth/client';

const schema = z.object({
  role: z.enum(['teacher', 'student']),
  name: z.string().trim().min(1, 'Enter your name').max(120, 'Too long'),
  email: z.email('Enter a valid email address'),
  password: z.string().min(8, 'Use at least 8 characters').max(128, 'Too long'),
});

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

export interface SignUpFormProps {
  /** Invite token when the person came from an invite link. */
  invite: string | null;
  defaultRole: 'teacher' | 'student';
  defaultEmail?: string;
  /** Hide the role choice (invites decide it). */
  lockRole?: boolean;
}

export function SignUpForm({ invite, defaultRole, defaultEmail = '', lockRole = false }: SignUpFormProps) {
  const router = useRouter();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useZodForm(schema, {
    defaultValues: { role: defaultRole, name: '', email: defaultEmail, password: '' },
  });

  if (sentTo) {
    return (
      <Callout tone="note" icon={<MailCheck />} title="Check your email">
        We sent a link to <strong>{sentTo}</strong>. Open it to confirm your email and continue. It expires in an hour.
      </Callout>
    );
  }

  return (
    <Form
      form={form}
      className="grid gap-4"
      onSubmit={async (values) => {
        const destination = invite
          ? `/invite/${invite}`
          : values.role === 'teacher'
            ? '/teach/onboarding'
            : '/learn/join';
        const { data, error } = await signUp.email({
          name: values.name,
          email: values.email,
          password: values.password,
          timeZone: browserTimeZone(),
          callbackURL: destination,
        });
        if (error) {
          if (error.status === 422 || error.code === 'USER_ALREADY_EXISTS' || error.code?.includes('EXISTS')) {
            applyServerErrors(form, { email: 'An account with this email already exists. Sign in instead.' });
            return;
          }
          if (error.code === 'PASSWORD_TOO_SHORT' || error.code === 'PASSWORD_TOO_LONG') {
            applyServerErrors(form, { password: error.message ?? 'Choose another password' });
            return;
          }
          applyServerErrors(
            form,
            undefined,
            error.status === 429 ? 'Too many attempts. Wait a minute and try again.' : (error.message ?? 'Couldn’t create your account. Try again.'),
          );
          return;
        }
        if (!data?.token) {
          setSentTo(values.email);
          return;
        }
        toast.success('Account created');
        router.replace(destination);
        router.refresh();
      }}
    >
      <FormError />
      {!lockRole && (
        <Fieldset legend="How will you use Debrief?">
              <RadioGroup
                variant="card"
                orientation="horizontal"
                value={form.watch('role')}
                onValueChange={(v) => form.setValue('role', v === 'student' ? 'student' : 'teacher')}
              >
                <RadioGroupItem
                  value="teacher"
                  variant="card"
                  label={
                    <span className="inline-flex items-center gap-2">
                      <Presentation aria-hidden className="size-4" /> I teach
                    </span>
                  }
                  description="Set up your classes and invite students"
                />
                <RadioGroupItem
                  value="student"
                  variant="card"
                  label={
                    <span className="inline-flex items-center gap-2">
                      <GraduationCap aria-hidden className="size-4" /> I’m a student
                    </span>
                  }
                  description="Join with your teacher’s link or code"
                />
              </RadioGroup>
        </Fieldset>
      )}
      <FormField control={form.control} name="name" label="Your name">
        {(field) => <Input {...field} autoComplete="name" placeholder="e.g. Priya Sharma" />}
      </FormField>
      <FormField control={form.control} name="email" label="Email">
        {(field) => <Input {...field} type="email" autoComplete="email" inputMode="email" />}
      </FormField>
      <FormField control={form.control} name="password" label="Password" hint="At least 8 characters">
        {(field) => <Input {...field} type="password" autoComplete="new-password" />}
      </FormField>
      <FormActions>
        <FormSubmit fullWidth>Create account</FormSubmit>
      </FormActions>
    </Form>
  );
}
