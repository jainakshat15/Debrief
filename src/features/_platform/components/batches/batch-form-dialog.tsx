'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  Button,
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  Fieldset,
  Input,
  NumberInput,
  RadioGroup,
  RadioGroupItem,
  Textarea,
  InfoTip,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { createBatchAction, updateBatchAction } from '../../actions/batches';

export interface BatchFormValues {
  name: string;
  kind: 'cohort' | 'group';
  expectedSize: number | null;
  description: string;
}

/** "New batch" / "Edit batch" dialog. Kinds use the prototype's words: Whole class / Group. */
export function BatchFormDialog({
  trigger,
  batchId,
  initial,
  onCreated,
}: {
  trigger: ReactNode;
  batchId?: string;
  initial?: BatchFormValues;
  onCreated?: (batchId: string) => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<BatchFormValues>(
    initial ?? { name: '', kind: 'cohort', expectedSize: null, description: '' },
  );
  const create = useAction(createBatchAction, {
    onSuccess: (data) => {
      toast.success(`Batch “${values.name.trim()}” created`);
      setOpen(false);
      if (onCreated) onCreated(data.batchId);
      else router.push(`/teach/batches/${data.batchId}`);
    },
  });
  const update = useAction(updateBatchAction, {
    onSuccess: () => {
      toast.success('Batch saved');
      setOpen(false);
      router.refresh();
    },
  });
  const pending = create.isPending || update.isPending;
  const errors = batchId ? update.fieldErrors : create.fieldErrors;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o && !batchId) setValues({ name: '', kind: 'cohort', expectedSize: null, description: '' });
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent size="md">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const input = {
              name: values.name,
              kind: values.kind,
              expectedSize: values.expectedSize,
              description: values.description,
              color: 'accent' as const,
            };
            if (batchId) void update.execute({ ...input, batchId });
            else void create.execute(input);
          }}
        >
          <DialogHeader>
            <DialogTitle>{batchId ? `Edit ${initial?.name ?? 'batch'}` : 'New batch'}</DialogTitle>
            <DialogDescription>
              A batch is any group of students you teach, schedule and share with together.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4">
            <Field label="Batch name" required error={errors?.name?.[0]}>
              <Input
                value={values.name}
                onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))}
                placeholder="e.g. DSA Batch 8"
                autoFocus
              />
            </Field>
            <Fieldset
              legend={
                <span className="inline-flex items-center gap-1.5">
                  Type
                  <InfoTip label="About batch type">
                    Only a label to help you sort batches. Whole classes are listed first on your dashboard
                    and in pickers.
                  </InfoTip>
                </span>
              }
            >
              <RadioGroup
                variant="card"
                value={values.kind}
                onValueChange={(k) => setValues((v) => ({ ...v, kind: k === 'group' ? 'group' : 'cohort' }))}
                aria-label="Batch type"
              >
                <RadioGroupItem
                  variant="card"
                  value="cohort"
                  label="Whole class"
                  description="Students who study together, e.g. DSA Batch 7"
                />
                <RadioGroupItem
                  variant="card"
                  value="group"
                  label="Group"
                  description="A smaller set inside a class, e.g. Needs support"
                />
              </RadioGroup>
            </Fieldset>
            <Field
              label="Expected size"
              optional
              hint="How many students you expect. Used for joining progress."
              error={errors?.expectedSize?.[0]}
            >
              <NumberInput
                value={values.expectedSize}
                onValueChange={(n) => setValues((v) => ({ ...v, expectedSize: n }))}
                min={1}
                max={5000}
                unit="students"
              />
            </Field>
            <Field label="Description" optional>
              <Textarea
                value={values.description}
                onChange={(e) => setValues((v) => ({ ...v, description: e.target.value }))}
                maxLength={500}
                minRows={2}
                placeholder="e.g. Weekday evening batch, placement prep"
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="primary" loading={pending}>
              {batchId ? 'Save changes' : 'Create batch'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
