'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Checkbox } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { setTodoDoneAction } from '../actions';

/** A class to-do the student can tick off (Due next, class Overview). */
export function TodoCheck({
  id,
  text,
  done,
  description,
  boxOnly = false,
}: {
  id: string;
  text: string;
  done: boolean;
  description?: string;
  /** Just the box (the row shows the text), labelled "Tick off: <text>". */
  boxOnly?: boolean;
}) {
  const router = useRouter();
  const [checked, setChecked] = useState(done);
  const action = useAction(setTodoDoneAction, { silent: true });
  return (
    <Checkbox
      data-todo={id}
      checked={checked}
      disabled={action.isPending}
      aria-label={boxOnly ? `Tick off: ${text}` : undefined}
      label={boxOnly ? undefined : <span className={checked ? 'text-ink-3 line-through' : undefined}>{text}</span>}
      description={boxOnly ? undefined : description}
      onCheckedChange={async (value) => {
        const next = value === true;
        setChecked(next);
        const r = await action.execute({ id, done: next });
        if (!r.ok) {
          setChecked(!next);
          toast.error(r.error.message);
          return;
        }
        toast.success(next ? 'Ticked off' : 'Marked as not done');
        router.refresh();
      }}
    />
  );
}
