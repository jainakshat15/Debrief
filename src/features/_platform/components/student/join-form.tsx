'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { Button, Field, Input } from '@/components/ui';
import { useAction } from '@/lib/actions/use-action';
import { resolveJoinCodeAction } from '../../actions/account';

/** Type a join code (ABCD-EFGH-JKMN) or paste an invite link. */
export function JoinForm() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const { execute, isPending, fieldErrors, error } = useAction(resolveJoinCodeAction, {
    silent: true,
    onSuccess: (data) => router.push(data.href),
  });
  const message = fieldErrors?.code?.[0] ?? (error && !fieldErrors ? error.message : undefined);
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void execute({ code });
      }}
    >
      <Field
        label="Join code or invite link"
        hint="For example ABCD-EFGH-JKMN, or the whole link your teacher sent."
        error={message}
      >
        <Input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="ABCD-EFGH-JKMN"
          className="font-mono"
        />
      </Field>
      <div className="flex justify-end">
        <Button
          type="submit"
          variant="primary"
          iconRight={<ArrowRight />}
          loading={isPending}
          disabled={!code.trim()}
        >
          Find my batch
        </Button>
      </div>
    </form>
  );
}
