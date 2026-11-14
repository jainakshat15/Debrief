'use client';

import { Award, CheckCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Avatar,
  Badge,
  Button,
  Cluster,
  DataTable,
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Link,
  NumberInput,
  Stack,
  Textarea,
  type ColumnDef,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { bulkGradeAction } from '../actions';
import { plural } from './format';

export interface QueueRowView {
  kind: 'submission' | 'quiz';
  id: string;
  title: string;
  studentName: string;
  submittedAgo: string;
  submittedAt: string | null;
  late: boolean;
  regrade: boolean;
  href: string;
  marks: number | null;
}

/** The "Work to grade" queue: oldest first; tick several submissions to give them the same marks. */
export function GradingQueueTable({ rows }: { rows: QueueRowView[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkOpen, setBulkOpen] = useState(false);

  const columns: ColumnDef<QueueRowView>[] = [
    {
      id: 'student',
      header: 'Student',
      sortValue: (r) => r.studentName,
      cell: (r) => (
        <Cluster gap="sm" wrap={false}>
          <Avatar name={r.studentName} size="sm" decorative />
          <span className="font-semibold text-ink">{r.studentName}</span>
        </Cluster>
      ),
    },
    {
      id: 'item',
      header: 'Work',
      sortValue: (r) => r.title,
      cell: (r) => (
        <Stack gap="xs">
          <span className="text-ink">{r.title}</span>
          <span className="text-small text-ink-3">{r.kind === 'quiz' ? 'Quiz · written answers' : 'Assignment'}</span>
        </Stack>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      cell: (r) => (
        <Cluster gap="xs">
          {r.regrade ? <Badge tone="info">Regrade asked</Badge> : <Badge tone="warning">To grade</Badge>}
          {r.late && <Badge tone="danger">Late</Badge>}
        </Cluster>
      ),
    },
    {
      id: 'waiting',
      header: 'Handed in',
      sortValue: (r) => r.submittedAt ?? '',
      cell: (r) => <span className="text-small text-ink-2">{r.submittedAgo}</span>,
    },
    {
      id: 'action',
      header: <span className="sr-only">Action</span>,
      mobileLabel: 'Action',
      align: 'right',
      cell: (r) => (
        <Button asChild size="sm" variant="primary">
          <Link href={r.href} variant="plain">
            {r.regrade ? 'Regrade' : 'Grade'}
          </Link>
        </Button>
      ),
    },
  ];

  const selectedRows = rows.filter((r) => selected.includes(r.id));

  return (
    <>
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        getRowLabel={(r) => `${r.studentName}: ${r.title}`}
        caption="Work to grade"
        captionHidden
        selectable
        selectedIds={selected}
        onSelectionChange={setSelected}
        isRowSelectable={(r) => r.kind === 'submission' && !r.regrade}
        bulkActions={(sel) => (
          <Button size="sm" variant="primary" iconLeft={<CheckCheck aria-hidden />} onClick={() => setBulkOpen(true)}>
            Grade {plural(sel.length, 'submission')}
          </Button>
        )}
        onRowClick={(r) => router.push(r.href)}
        emptyState={
          <EmptyState
            icon={<Award aria-hidden />}
            title="No submissions waiting."
            description="When students hand in work, it shows up here, oldest first."
            action={
              <Button asChild>
                <Link href="/teach/assignments" variant="plain">
                  Open assignments
                </Link>
              </Button>
            }
          />
        }
      />
      {bulkOpen && (
        <BulkGradeDialog
          rows={selectedRows}
          onClose={(done) => {
            setBulkOpen(false);
            if (done) {
              setSelected([]);
              router.refresh();
            }
          }}
        />
      )}
    </>
  );
}

function BulkGradeDialog({ rows, onClose }: { rows: QueueRowView[]; onClose: (done: boolean) => void }) {
  const max = Math.min(...rows.map((r) => r.marks ?? 0));
  const [score, setScore] = useState<number | null>(max);
  const [feedback, setFeedback] = useState('');
  const grade = useAction(bulkGradeAction, {
    onSuccess: (d) => {
      toast.success(
        d.skipped
          ? `${plural(d.graded, 'submission')} graded · ${d.skipped} skipped (already graded or changed)`
          : `${plural(d.graded, 'submission')} graded`,
      );
      onClose(true);
    },
  });
  const scoreError = grade.fieldErrors?.score?.[0] ?? (score !== null && score > max ? `Up to ${max} marks` : undefined);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Grade {plural(rows.length, 'submission')}</DialogTitle>
          <DialogDescription>
            Everyone you picked gets the same marks and feedback. Late penalties still apply.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Stack gap="md">
            <Field label={`Marks (out of ${max})`} required error={scoreError}>
              <NumberInput value={score} onValueChange={setScore} min={0} max={max} step={0.5} />
            </Field>
            <Field label="Feedback" optional>
              <Textarea
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder="One strength, one thing to improve"
                maxLength={10000}
              />
            </Field>
          </Stack>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button
            variant="primary"
            loading={grade.isPending}
            disabled={score === null || score > max}
            onClick={() =>
              void grade.execute({ submissionIds: rows.map((r) => r.id), score: score ?? 0, feedback })
            }
          >
            Save grades
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
