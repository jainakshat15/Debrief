'use client';

import { Copy, MoreHorizontal, Pencil, Send, Tag, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import type { ContentType } from '@/db/schema/content';
import { useAction } from '@/lib/actions/use-action';
import { deleteItemsAction, duplicateItemAction } from '../actions';
import { MoveDialog } from './move-dialog';
import { ShareDialog, type ExistingShareDTO } from './share-dialog';
import { editHref, type BatchDTO, type SyllabusDTO } from './types';

/** Action row on an item's page: Share (auto-opens with ?share=1), Edit, and a menu with Duplicate / Move / Delete. */
export function ItemActions({
  item,
  batches,
  syllabus,
  existing,
  autoShare,
  canEdit,
}: {
  item: {
    id: string;
    type: ContentType;
    title: string;
    classId: string | null;
    subjectId: string | null;
    chapterId: string | null;
    topicIds: string[];
  };
  batches: BatchDTO[];
  syllabus: SyllabusDTO;
  existing: ExistingShareDTO[];
  autoShare: boolean;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [shareOpen, setShareOpen] = useState(autoShare);
  const [moveOpen, setMoveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const del = useAction(deleteItemsAction);
  const dup = useAction(duplicateItemAction, {
    onSuccess: (d) => {
      toast.success('Copy saved as a draft');
      router.push(`/teach/library/${d.id}`);
    },
    onError: (e) => toast.error(e.message || 'Couldn’t duplicate'),
  });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="primary"
        iconLeft={<Send aria-hidden />}
        onClick={() => setShareOpen(true)}
        disabled={!canEdit}
      >
        Share
      </Button>
      <Button asChild iconLeft={<Pencil aria-hidden />}>
        <Link href={editHref(item)}>Edit</Link>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton label="More actions" icon={<MoreHorizontal />} variant="secondary" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            icon={<Copy aria-hidden />}
            onSelect={() => void dup.execute({ itemId: item.id })}
          >
            Duplicate
          </DropdownMenuItem>
          <DropdownMenuItem icon={<Tag aria-hidden />} onSelect={() => setMoveOpen(true)}>
            Move to topic
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem tone="danger" icon={<Trash2 aria-hidden />} onSelect={() => setDeleteOpen(true)}>
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {shareOpen ? (
        <ShareDialog
          open
          onOpenChange={setShareOpen}
          itemIds={[item.id]}
          title={item.title}
          batches={batches}
          classId={item.classId}
          isQuiz={item.type === 'quiz'}
          existing={existing}
        />
      ) : null}
      {moveOpen ? (
        <MoveDialog
          open
          onOpenChange={setMoveOpen}
          itemIds={[item.id]}
          syllabus={syllabus}
          initial={{ subjectId: item.subjectId, chapterId: item.chapterId, topicIds: item.topicIds }}
        />
      ) : null}
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        tone="danger"
        title={`Delete “${item.title}”?`}
        description="Students lose access straight away. Marks already given stay in the gradebook."
        confirmLabel="Delete item"
        onConfirm={async () => {
          const r = await del.execute({ itemIds: [item.id] });
          if (!r.ok) throw new Error(r.error.message);
          toast.success('Deleted');
          router.push('/teach/library');
          router.refresh();
        }}
      />
    </div>
  );
}
