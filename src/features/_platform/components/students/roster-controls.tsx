'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Mail, Minus, Pencil, Plus, Upload, Users } from 'lucide-react';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Chip,
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  Field,
  FileDropzone,
  IconButton,
  Input,
  Select,
  Textarea,
  cn,
  type DropzoneFile,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { importCsvAction } from '../../actions/batches';
import { addStudentAction, addToBatchAction, inviteStudentAction, removeFromBatchAction } from '../../actions/roster';
import { readCsvFile } from '../batches/add-students-card';
import { BatchFormDialog, type BatchFormValues } from '../batches/batch-form-dialog';
import { ImportReport, type ReportData } from '../batches/import-report';

/** A batch the teacher can manage (teaches it, or owns/admins the workspace). */
export interface RosterBatch {
  id: string;
  name: string;
  kind: 'cohort' | 'group';
  expectedSize: number | null;
  description: string | null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------- add one student

/** "Add a student": name, email, phone, batches (toggle chips) and whether to email the invite now. */
export function AddStudentDialog({ batches, trigger }: { batches: RosterBatch[]; trigger: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [sendInvite, setSendInvite] = useState(true);
  const add = useAction(addStudentAction, {
    onSuccess: (data) => {
      const first = name.trim().split(/\s+/)[0] ?? name;
      toast.success(
        data.invited
          ? `${first} added. Invite sent to ${email.trim()}`
          : data.alreadyJoined
            ? `${first} added. They already have an account, so they’re in`
            : `${first} added`,
      );
      setOpen(false);
      router.refresh();
    },
  });

  function reset() {
    setName('');
    setEmail('');
    setPhone('');
    setPicked([]);
    setSendInvite(true);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent size="md">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void add.execute({ name, email, phone, batchIds: picked, sendInvite: sendInvite && picked.length > 0 });
          }}
        >
          <DialogHeader>
            <DialogTitle>Add a student</DialogTitle>
            <DialogDescription>
              They go on your roster. Put them in a batch so batch classes, work and content reach them.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" required error={add.fieldErrors?.name?.[0]}>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Diya Menon" autoFocus />
              </Field>
              <Field label="Email" required error={add.fieldErrors?.email?.[0]}>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="diya@school.edu"
                  autoComplete="off"
                />
              </Field>
            </div>
            <Field label="Phone" optional error={add.fieldErrors?.phone?.[0]}>
              <Input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98xxx xxxxx"
              />
            </Field>
            <Field
              label="Batches"
              optional
              hint={batches.length ? 'Pick one or more.' : 'You have no batches yet. Create one first, or add them now and put them in a batch later.'}
              error={add.fieldErrors?.batchIds?.[0]}
            >
              <div className="flex flex-wrap gap-2" role="group" aria-label="Batches">
                {batches.map((b) => {
                  const on = picked.includes(b.id);
                  return (
                    <Button
                      key={b.id}
                      type="button"
                      size="sm"
                      variant={on ? 'primary' : 'secondary'}
                      aria-pressed={on}
                      iconLeft={<Users aria-hidden />}
                      onClick={() => setPicked((p) => (on ? p.filter((x) => x !== b.id) : [...p, b.id]))}
                    >
                      {b.name}
                    </Button>
                  );
                })}
              </div>
            </Field>
            <Checkbox
              label="Email them an invite to the student portal"
              description={
                picked.length
                  ? 'They get a link to sign up and see their classes, summaries and work.'
                  : 'Pick a batch first. Invites are sent for a batch.'
              }
              disabled={!picked.length}
              checked={sendInvite && picked.length > 0}
              onCheckedChange={(v) => setSendInvite(v === true)}
            />
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="primary" iconLeft={<Plus />} loading={add.isPending}>
              Add student
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- import

/** "Import students": pick the batch, drop a CSV (or paste), optionally email invites; shows what happened. */
export function ImportStudentsDialog({ batches, trigger }: { batches: RosterBatch[]; trigger: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [batchId, setBatchId] = useState(batches[0]?.id ?? '');
  const [files, setFiles] = useState<DropzoneFile[]>([]);
  const [pasted, setPasted] = useState('');
  const [sendEmails, setSendEmails] = useState(true);
  const [report, setReport] = useState<ReportData | null>(null);
  const batchName = batches.find((b) => b.id === batchId)?.name ?? 'the batch';
  const importCsv = useAction(importCsvAction, {
    onSuccess: (data) => {
      setReport(data);
      setFiles([]);
      setPasted('');
      const ok = data.invited.length + data.added.length + data.alreadyJoined.length;
      if (ok) toast.success(`${plural(ok, 'student')} imported into ${batchName}`);
      else toast.warning('No students were imported. Check the skipped rows.');
      router.refresh();
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setReport(null);
          setFiles([]);
          setPasted('');
          if (!batches.some((b) => b.id === batchId)) setBatchId(batches[0]?.id ?? '');
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Import students</DialogTitle>
          <DialogDescription>Add a whole list at once into one of your batches.</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          {batches.length === 0 ? (
            <p className="text-small text-ink-2">Create a batch first, then import its students into it.</p>
          ) : (
            <>
              <Field label="Into batch" required>
                <Select
                  value={batchId}
                  onValueChange={setBatchId}
                  options={batches.map((b) => ({ value: b.id, label: b.name }))}
                  aria-label="Into batch"
                />
              </Field>
              <FileDropzone
                files={files}
                onFilesChange={setFiles}
                accept=".csv,text/csv,text/plain"
                maxFiles={1}
                maxSize={500_000}
                title="Drop a .csv file"
                description="Columns: Name, Email. The first row can be headers. From Excel or Google Sheets, save or download the sheet as CSV."
              />
              <Field label="Or paste the list" optional hint="One student per line: name, email">
                <Textarea
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value)}
                  minRows={3}
                  placeholder={'Aarav Patel, aarav@example.com\nSneha Iyer, sneha@example.com'}
                />
              </Field>
              <Checkbox
                label="Email an invite to each student"
                description="Off: they’re added to the roster and get class emails; invite them later."
                checked={sendEmails}
                onCheckedChange={(v) => setSendEmails(v === true)}
              />
              {report && <ImportReport report={report} />}
            </>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button">{report ? 'Done' : 'Cancel'}</Button>
          </DialogClose>
          {batches.length > 0 && (
            <Button
              variant="primary"
              iconLeft={<Upload />}
              loading={importCsv.isPending}
              disabled={!batchId || (!files.length && !pasted.trim())}
              onClick={async () => {
                let csv = pasted;
                const file = files[0]?.file;
                if (file) {
                  try {
                    csv = `${await readCsvFile(file)}\n${pasted}`;
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : 'Couldn’t read the file');
                    return;
                  }
                }
                await importCsv.execute({ batchId, csv, sendEmails });
              }}
            >
              Import students
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- batch chips on a row

/** A student's batch chips: × removes them from that batch (after asking), "+ Batch" adds them to another. */
export function RowBatches({
  student,
  batches,
  allBatches,
  showAdd = true,
}: {
  student: { id: string; name: string };
  batches: { id: string; name: string }[];
  allBatches: RosterBatch[];
  /** Show the "+ Batch" menu (off where an "Add to batch" button sits nearby). */
  showAdd?: boolean;
}) {
  const router = useRouter();
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const manageable = new Set(allBatches.map((b) => b.id));
  const addable = allBatches.filter((b) => !batches.some((x) => x.id === b.id));
  const add = useAction(addToBatchAction, {
    onSuccess: () => router.refresh(),
  });
  const remove = useAction(removeFromBatchAction, { silent: true });

  return (
    <span className="flex flex-wrap items-center gap-1" data-row-ignore>
      {batches.map((b) => (
        <Chip
          key={b.id}
          tone="accent"
          onRemove={manageable.has(b.id) ? () => setRemoving(b) : undefined}
          removeLabel={`${student.name} from ${b.name}`}
        >
          {b.name}
        </Chip>
      ))}
      {batches.length === 0 && <span className="text-small text-ink-3">Not in a batch</span>}
      {showAdd && addable.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="ghost" iconLeft={<Plus aria-hidden />} aria-label={`Add ${student.name} to a batch`}>
              Batch
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuLabel>Add to batch</DropdownMenuLabel>
            {addable.map((b) => (
              <DropdownMenuItem
                key={b.id}
                icon={<Users />}
                onSelect={async () => {
                  const r = await add.execute({ batchId: b.id, studentIds: [student.id] });
                  if (r.ok) toast.success(`${student.name} added to ${b.name}`);
                }}
              >
                {b.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${student.name} from ${removing?.name ?? 'this batch'}?`}
        description="Their past work and marks stay. They stop getting this batch’s new classes, work and content."
        confirmLabel={`Remove from ${removing?.name ?? 'batch'}`}
        tone="danger"
        onConfirm={async () => {
          if (!removing) return;
          const r = await remove.execute({ batchId: removing.id, studentIds: [student.id] });
          if (!r.ok) throw new Error(r.error.message);
          toast.success(`${student.name} removed from ${removing.name}`);
          router.refresh();
        }}
      />
    </span>
  );
}

// ---------------------------------------------------------------- bulk actions

/** "Add to batch" / "Remove from batch" for the selected rows. */
export function BulkBatchActions({
  selected,
  allBatches,
}: {
  selected: { id: string; batches: { id: string }[] }[];
  allBatches: RosterBatch[];
}) {
  const router = useRouter();
  const ids = selected.map((s) => s.id);
  const inSome = allBatches.filter((b) => selected.some((s) => s.batches.some((x) => x.id === b.id)));
  const [removing, setRemoving] = useState<RosterBatch | null>(null);
  const add = useAction(addToBatchAction);
  const remove = useAction(removeFromBatchAction, { silent: true });

  if (!allBatches.length) return null;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="primary" iconLeft={<Plus aria-hidden />} loading={add.isPending}>
            Add to batch
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {allBatches.map((b) => (
            <DropdownMenuItem
              key={b.id}
              icon={<Users />}
              onSelect={async () => {
                const r = await add.execute({ batchId: b.id, studentIds: ids });
                if (r.ok) {
                  toast.success(`${plural(r.data.added, 'student')} added to ${b.name}`);
                  router.refresh();
                }
              }}
            >
              {b.name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {inSome.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" iconLeft={<Minus aria-hidden />}>
              Remove from batch
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {inSome.map((b) => (
              <DropdownMenuItem key={b.id} icon={<Users />} onSelect={() => setRemoving(b)}>
                {b.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${plural(selected.filter((s) => s.batches.some((x) => x.id === removing?.id)).length, 'student')} from ${removing?.name ?? 'the batch'}?`}
        description="Their past work and marks stay. They stop getting this batch’s new classes, work and content."
        confirmLabel={`Remove from ${removing?.name ?? 'batch'}`}
        tone="danger"
        onConfirm={async () => {
          if (!removing) return;
          const r = await remove.execute({ batchId: removing.id, studentIds: ids });
          if (!r.ok) throw new Error(r.error.message);
          toast.success(`${plural(r.data.removed, 'student')} removed from ${removing.name}`);
          router.refresh();
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------- invite

/** Emails one student an invite to the student portal. */
export function InviteStudentButton({
  student,
  invitedAt,
  label,
}: {
  student: { id: string; name: string };
  invitedAt: string | null;
  /** Visible text (default "Invite" / "Send again"). */
  label?: string;
}) {
  const router = useRouter();
  const invite = useAction(inviteStudentAction, {
    onSuccess: (data) => {
      toast.success(`Invite sent to ${data.email}`);
      router.refresh();
    },
  });
  return (
    <Button
      size="sm"
      variant="ghost"
      iconLeft={<Mail aria-hidden />}
      loading={invite.isPending}
      onClick={() => void invite.execute({ studentId: student.id })}
      data-row-ignore
    >
      {label ?? (invitedAt ? 'Send again' : 'Invite')}
      <span className="sr-only">
        {label ? ` (${student.name})` : invitedAt ? ` the invite to ${student.name}` : ` ${student.name}`}
      </span>
    </Button>
  );
}

/** "Add to batch" menu for one student (profile header). */
export function AddToBatchButton({
  student,
  inBatchIds,
  allBatches,
}: {
  student: { id: string; name: string };
  inBatchIds: string[];
  allBatches: RosterBatch[];
}) {
  const router = useRouter();
  const addable = allBatches.filter((b) => !inBatchIds.includes(b.id));
  const add = useAction(addToBatchAction);
  if (!addable.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button iconLeft={<Users aria-hidden />} loading={add.isPending}>
          Add to batch
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {addable.map((b) => (
          <DropdownMenuItem
            key={b.id}
            icon={<Users />}
            onSelect={async () => {
              const r = await add.execute({ batchId: b.id, studentIds: [student.id] });
              if (r.ok) {
                toast.success(`${student.name} added to ${b.name}`);
                router.refresh();
              }
            }}
          >
            {b.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---------------------------------------------------------------- batches

/** Pencil button that opens the batch editor. */
export function EditBatchButton({ batch, className }: { batch: RosterBatch; className?: string }) {
  const initial: BatchFormValues = {
    name: batch.name,
    kind: batch.kind,
    expectedSize: batch.expectedSize,
    description: batch.description ?? '',
  };
  return (
    <BatchFormDialog
      batchId={batch.id}
      initial={initial}
      trigger={<IconButton size="sm" variant="ghost" label={`Edit ${batch.name}`} icon={<Pencil />} className={cn(className)} />}
    />
  );
}

/** "New batch" button; stays on the page after creating. */
export function NewBatchButton() {
  const router = useRouter();
  return (
    <BatchFormDialog
      onCreated={() => router.refresh()}
      trigger={
        <Button size="sm" iconLeft={<Plus />}>
          New batch
        </Button>
      }
    />
  );
}
