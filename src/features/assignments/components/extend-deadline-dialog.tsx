'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Button,
  DateTimePicker,
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { extendDeadlineAction } from '../actions';
import { fromWallClock, toWallClock } from '../zoned-time';

/** Gives one student a later due date (or removes their extension). */
export function ExtendDeadlineDialog({
  open,
  onOpenChange,
  assignmentId,
  student,
  currentDueAt,
  extendedDueAt,
  timeZone,
  timeZoneNote,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  assignmentId: string;
  student: { id: string; name: string } | null;
  currentDueAt: string | null;
  extendedDueAt: string | null;
  /** The teacher's time zone; the picker shows and reads times in it, not the device's. */
  timeZone: string;
  timeZoneNote: string;
}) {
  const router = useRouter();
  const base = extendedDueAt ?? currentDueAt;
  const [value, setValue] = useState<Date | null>(() =>
    base ? new Date(new Date(base).getTime() + 2 * 86_400_000) : null,
  );
  const extend = useAction(extendDeadlineAction, {
    onSuccess: (d) => {
      toast.success(d.extended ? `New deadline set for ${student?.name ?? 'the student'}` : 'Extension removed');
      onOpenChange(false);
      router.refresh();
    },
  });
  const error = extend.fieldErrors?.dueAt?.[0];
  if (!student) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Extend the deadline for {student.name}</DialogTitle>
          <DialogDescription>
            Only {student.name.split(' ')[0]} gets the new date. Work handed in before it isn’t late.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field label="New deadline" required error={error}>
            <DateTimePicker
              value={value ? toWallClock(value, timeZone) : null}
              onValueChange={(wall) => setValue(wall ? fromWallClock(wall, timeZone) : null)}
              min={currentDueAt ? toWallClock(new Date(currentDueAt), timeZone) : undefined}
              defaultTime="23:59"
              dateLabel="New due date"
              timeLabel="New due time"
              timeZoneNote={timeZoneNote}
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          {extendedDueAt && (
            <Button
              variant="ghost"
              loading={extend.isPending}
              onClick={() => void extend.execute({ assignmentId, studentId: student.id, dueAt: null })}
            >
              Remove extension
            </Button>
          )}
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button
            variant="primary"
            loading={extend.isPending}
            disabled={!value}
            onClick={() => void extend.execute({ assignmentId, studentId: student.id, dueAt: value })}
          >
            Extend deadline
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
