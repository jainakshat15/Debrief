'use client';

import { ChevronDown, Sparkles } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { draftAssignmentAction } from '../actions';
import { ASSIGNMENT_DRAFT_KINDS, type AssignmentDraft, type AssignmentDraftKind } from '../schemas';

export interface DraftAssignmentButtonProps {
  classId: string | null;
  topicIds: string[];
  difficulty: 'easy' | 'medium' | 'hard' | 'mixed' | null;
  /** Marks already set in the form (kept by the draft). */
  marks: number | null;
  onDraft: (draft: AssignmentDraft) => void;
}

/**
 * "Draft with AI" in the assignment form (prototype `tk-ai`): pick what kind of work, and the AI writes the title,
 * instructions, marks and a rubric suggestion from the linked class or topics. Nothing is saved. Render only when
 * `ai_content` is effective for the teacher.
 */
export function DraftAssignmentButton({ classId, topicIds, difficulty, marks, onDraft }: DraftAssignmentButtonProps) {
  const draft = useAction(draftAssignmentAction, {
    onSuccess: (d) => {
      onDraft(d);
      toast.success('Draft ready. Edit anything before sending.');
    },
    onError: (e) => toast.error(e.message || 'The AI couldn’t draft this assignment'),
  });
  const run = (kind: AssignmentDraftKind) => {
    if (!classId && topicIds.length === 0) {
      toast.warning('Pick a class or at least one topic first');
      return;
    }
    void draft.execute({ classId, topicIds, difficulty, kind, marks: marks ?? undefined });
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          iconLeft={<Sparkles aria-hidden />}
          iconRight={<ChevronDown aria-hidden />}
          loading={draft.isPending}
          loadingText="Drafting…"
        >
          Draft with AI{classId ? ' from this class' : topicIds.length ? ' from these topics' : ''}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>What should students do?</DropdownMenuLabel>
        {(Object.keys(ASSIGNMENT_DRAFT_KINDS) as AssignmentDraftKind[]).map((k) => (
          <DropdownMenuItem key={k} onSelect={() => run(k)}>
            {ASSIGNMENT_DRAFT_KINDS[k]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
