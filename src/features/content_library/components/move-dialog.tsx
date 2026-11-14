'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Button,
  Combobox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Select,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { moveItemsAction } from '../actions';
import type { SyllabusDTO } from './types';

const NONE = '__none';

/** Files items under a subject › chapter › topics (or takes them out of the syllabus). */
export function MoveDialog({
  open,
  onOpenChange,
  itemIds,
  syllabus,
  initial,
  onMoved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemIds: string[];
  syllabus: SyllabusDTO;
  initial?: { subjectId: string | null; chapterId: string | null; topicIds: string[] };
  onMoved?: () => void;
}) {
  const router = useRouter();
  const [subjectId, setSubjectId] = useState<string>(initial?.subjectId ?? syllabus.subjects[0]?.id ?? NONE);
  const [chapterId, setChapterId] = useState<string | null>(
    initial?.chapterId ?? syllabus.subjects[0]?.chapters[0]?.id ?? null,
  );
  const [topicIds, setTopicIds] = useState<string[]>(initial?.topicIds ?? []);
  const move = useAction(moveItemsAction, {
    onSuccess: (d) => {
      toast.success(`Moved ${d.moved} item${d.moved === 1 ? '' : 's'}`);
      onOpenChange(false);
      onMoved?.();
      router.refresh();
    },
    onError: (e) => toast.error(e.message || 'Couldn’t move'),
  });
  const subject = syllabus.subjects.find((s) => s.id === subjectId);
  const chapter = subject?.chapters.find((c) => c.id === chapterId);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Move to topic</DialogTitle>
          <DialogDescription>
            {itemIds.length === 1
              ? 'Choose where this item sits in your syllabus.'
              : `Choose where these ${itemIds.length} items sit in your syllabus.`}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          <Field label="Subject">
            <Select
              value={subjectId}
              onValueChange={(v) => {
                setSubjectId(v);
                setChapterId(syllabus.subjects.find((s) => s.id === v)?.chapters[0]?.id ?? null);
                setTopicIds([]);
              }}
              options={[
                ...syllabus.subjects.map((s) => ({ value: s.id, label: s.name })),
                { value: NONE, label: 'Not linked to the syllabus' },
              ]}
            />
          </Field>
          {subject ? (
            <>
              <Field label="Chapter">
                <Select
                  value={chapterId ?? undefined}
                  onValueChange={(v) => {
                    setChapterId(v);
                    setTopicIds([]);
                  }}
                  options={subject.chapters.map((c) => ({ value: c.id, label: c.name }))}
                />
              </Field>
              <Field label="Topics" optional>
                <Combobox
                  multiple
                  options={(chapter?.topics ?? []).map((t) => ({ value: t.id, label: t.name }))}
                  value={topicIds}
                  onValueChange={setTopicIds}
                  placeholder="Pick topics"
                />
              </Field>
            </>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant="primary"
            loading={move.isPending}
            onClick={() =>
              void move.execute({
                itemIds,
                subjectId: subject ? subject.id : null,
                chapterId: subject ? chapterId : null,
                topicIds: subject ? topicIds : [],
              })
            }
          >
            Move
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
