'use client';

import { ChevronDown, Sparkles } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  Textarea,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { refineAction } from '../actions';
import { REFINE_INSTRUCTIONS, type RefineInstruction } from '../schemas';

/** "Refine with AI": easier / harder / shorter / add examples / write again / own instruction. */
export function RefineMenu({ itemId, size = 'md' }: { itemId: string; size?: 'sm' | 'md' }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [pending, setPending] = useState<RefineInstruction | null>(null);
  const refine = useAction(refineAction, {
    onSuccess: () => {
      toast.success('Updated. Check the changes before sharing.');
      setOpen(false);
      setPrompt('');
      router.refresh();
    },
    onError: (e) => toast.error(e.message || 'The AI couldn’t change it'),
  });
  const run = async (instruction: RefineInstruction) => {
    setPending(instruction);
    await refine.execute({ itemId, instruction, prompt: instruction === 'custom' ? prompt : null });
    setPending(null);
  };
  const quick: RefineInstruction[] = ['easier', 'harder', 'shorter', 'examples'];
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size={size}
            iconLeft={<Sparkles aria-hidden />}
            iconRight={<ChevronDown aria-hidden />}
            loading={refine.isPending && pending !== 'custom'}
            loadingText="Changing…"
          >
            Refine with AI
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {quick.map((k) => (
            <DropdownMenuItem key={k} onSelect={() => void run(k)}>
              {REFINE_INSTRUCTIONS[k]}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onSelect={() => void run('regenerate')}>
            {REFINE_INSTRUCTIONS.regenerate}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setOpen(true)}>Tell the AI what to change…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Tell the AI what to change</DialogTitle>
            <DialogDescription>
              Say it in plain words. Your current version is replaced; you can edit after.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Field label="What to change" error={refine.fieldErrors?.prompt?.[0]}>
              <Textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                minRows={3}
                maxLength={1_000}
                placeholder="e.g. Add two questions on negative cycles"
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              iconLeft={<Sparkles aria-hidden />}
              loading={refine.isPending}
              disabled={!prompt.trim()}
              onClick={() => void run('custom')}
            >
              Change it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
