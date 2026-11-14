'use client';

import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  Combobox,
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
import { accountSchema } from '../../schemas';
import { saveAccountAction } from '../../actions/account';

function zones(current: string) {
  let list: string[] = [];
  try {
    list = Intl.supportedValuesOf('timeZone');
  } catch {
    list = ['Asia/Kolkata', 'UTC'];
  }
  if (!list.includes(current)) list = [current, ...list];
  return list.map((z) => ({ value: z, label: z.replaceAll('_', ' ') }));
}

/** Name and time zone (students and anyone without a teacher profile). */
export function AccountForm({ name, timeZone }: { name: string; timeZone: string }) {
  const router = useRouter();
  const options = useMemo(() => zones(timeZone), [timeZone]);
  const form = useZodForm(accountSchema, { defaultValues: { name, timeZone } });
  return (
    <Form
      form={form}
      className="grid gap-4"
      onSubmit={async (values) => {
        const res = await saveAccountAction(values);
        if (!res.ok) return applyServerErrors(form, res.error.fieldErrors, res.error.message);
        toast.success('Account saved');
        router.refresh();
      }}
    >
      <FormError />
      <FormField control={form.control} name="name" label="Your name">
        {(field) => <Input {...field} autoComplete="name" />}
      </FormField>
      <FormField
        control={form.control}
        name="timeZone"
        label="Time zone"
        info="Class times and due dates are shown in this time zone."
      >
        {(field) => (
          <Combobox
            options={options}
            value={field.value}
            onValueChange={(v) => v && field.onChange(v)}
            clearable={false}
          />
        )}
      </FormField>
      <FormActions>
        <FormSubmit>Save account</FormSubmit>
      </FormActions>
    </Form>
  );
}
