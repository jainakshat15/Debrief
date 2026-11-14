'use client';

import { Bell, Bot, Check, Download, MessageSquare, MoreHorizontal, RotateCcw, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import {
  Avatar,
  Button,
  Card,
  CardBody,
  CardHeader,
  Chip,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  IconButton,
  InfoTip,
  Input,
  Meter,
  ProgressBar,
  SegmentedControl,
  Select,
  Stat,
  StatGrid,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import {
  confirmParticipantAction,
  exportAttendanceAction,
  markAllPresentAction,
  notifyAbsentAction,
  setAttendanceNoteAction,
  setAttendanceStatusAction,
  undoAttendanceChangesAction,
} from '../actions';
import type { TeacherAttendanceData } from '../server/service';

type Status = 'present' | 'late' | 'absent' | 'excused';
type Filter = 'all' | 'late' | 'absent' | 'excused' | 'silent';

const STATUS_LABEL: Record<Status, string> = { present: 'Present', late: 'Late', absent: 'Absent', excused: 'Excused' };
const STATUS_OPTIONS = (Object.keys(STATUS_LABEL) as Status[]).map((value) => ({ value, label: STATUS_LABEL[value] }));
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'late', label: 'Late' },
  { id: 'absent', label: 'Absent' },
  { id: 'excused', label: 'Excused' },
  { id: 'silent', label: 'Didn’t speak' },
];
const NOBODY = '__none__';

/** Teacher attendance tab body (prototype: teacher/34-attendance.js). */
export function AttendanceBoard({
  data,
  platform,
  timeZone,
}: {
  data: TeacherAttendanceData;
  platform: string | null;
  timeZone: string;
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>('all');
  const [pending, startTransition] = useTransition();
  const [notes, setNotes] = useState<Record<string, string>>(() =>
    Object.fromEntries(data.rows.map((r) => [r.studentId, r.note ?? ''])),
  );
  const [picks, setPicks] = useState<Record<string, string>>(() =>
    Object.fromEntries(data.unmatched.map((u) => [u.participantId, u.suggestedStudentId ?? NOBODY])),
  );
  const fmt = useMemo(() => new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone }), [timeZone]);

  const rows = data.rows.filter((r) =>
    filter === 'all' ? true : filter === 'silent' ? r.taken && !r.spoke && r.status !== 'absent' : r.taken && r.status === filter,
  );
  const c = data.counts;

  const run = (fn: () => Promise<{ ok: boolean; error?: { message: string } }>, success: string) =>
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) {
        toast.error(res.error?.message ?? 'Something went wrong.');
        return;
      }
      toast.success(success);
      router.refresh();
    });

  const exportCsv = () =>
    startTransition(async () => {
      const res = await exportAttendanceAction({ classId: data.classId });
      if (!res.ok) {
        toast.error(res.error.message);
        return;
      }
      const blob = new Blob([res.data.csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.data.filename;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Attendance downloaded');
    });

  const source = data.fromUpload ? 'recording' : `${platform ?? 'meeting'} meeting`;

  return (
    <div className="grid gap-5">
      <StatGrid>
        <Stat
          label="Attendance"
          value={`${c.rate}%`}
          info="Students who came, on time or late, out of everyone expected in this class."
          hint={
            <span className="grid gap-1">
              <Meter label="Attendance rate" hideLabel value={c.attended} min={0} max={Math.max(1, c.total)} low={c.total * 0.6} high={c.total * 0.85} optimum="high" size="sm" valueText={`${c.attended} of ${c.total}`} />
              <span>
                {c.attended} of {c.total} attended
              </span>
            </span>
          }
          tone="accent"
        />
        <Stat label="Present" value={c.present} tone="success" />
        <Stat label="Late" value={c.late} tone="warning" />
        <Stat label="Absent" value={c.absent} tone="danger" />
        <Stat label="Excused" value={c.excused} tone="info" />
      </StatGrid>

      <Card>
        <CardHeader
          title="Who was in class"
          description={
            <span className="inline-flex flex-wrap items-center gap-1">
              <Bot aria-hidden className="size-4" />
              {data.hasRecording && !data.fromUpload
                ? `Taken by AI from the ${source}: who joined, when, and who spoke. `
                : data.fromUpload
                  ? 'Uploaded recordings have no join times, so mark attendance yourself. '
                  : 'Attendance is taken automatically once the class is recorded. You can also mark it yourself. '}
              {data.editedCount ? `${data.editedCount} changed by you.` : 'Change anything that’s wrong.'}
            </span>
          }
          actions={
            <div className="flex flex-wrap gap-2">
              <ConfirmDialog
                trigger={
                  <Button size="sm" iconLeft={<RotateCcw />} disabled={!data.editedCount || pending}>
                    Undo my changes
                  </Button>
                }
                title="Undo your attendance changes?"
                description="Throw away your changes and go back to the attendance the AI worked out. Notes are kept."
                confirmLabel="Undo my changes"
                onConfirm={async () => {
                  const res = await undoAttendanceChangesAction({ classId: data.classId });
                  if (!res.ok) throw new Error(res.error.message);
                  toast.success('Your changes undone. Showing the AI attendance.');
                  router.refresh();
                }}
              />
              <Button
                size="sm"
                variant="primary"
                iconLeft={<Check />}
                loading={pending}
                onClick={() => run(() => markAllPresentAction({ classId: data.classId }), 'Everyone marked present')}
              >
                Mark all present
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <IconButton label="More attendance actions" icon={<MoreHorizontal />} variant="secondary" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem icon={<Download />} onSelect={exportCsv}>
                    Download CSV
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    icon={<Bell />}
                    disabled={c.absent === 0}
                    onSelect={() =>
                      run(async () => {
                        const res = await notifyAbsentAction({ classId: data.classId });
                        return res.ok ? { ok: true } : res;
                      }, 'Absent students notified')
                    }
                  >
                    Notify absent students
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          }
        />
        <CardBody>
          <div className="grid gap-4">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
              {FILTERS.map((f) => (
                <Chip key={f.id} selected={filter === f.id} onClick={() => setFilter(f.id)}>
                  {f.label}
                </Chip>
              ))}
            </div>
            {rows.length === 0 ? (
              <EmptyState
                size="compact"
                icon={<Users />}
                title={filter === 'all' ? 'No students linked to this class' : 'Nobody in this group'}
                description={filter === 'all' ? 'Add a batch to the class to take attendance.' : undefined}
              />
            ) : (
              <TableContainer stickyFirstColumn>
                <Table className="min-w-[980px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Joined</TableHead>
                      <TableHead>Time in class</TableHead>
                      <TableHead>
                        <span className="inline-flex items-center gap-1">
                          Talk time
                          <InfoTip label="Talk time">How long the student spoke, from the recording. Silent means they joined but never spoke.</InfoTip>
                        </span>
                      </TableHead>
                      <TableHead>
                        <span className="inline-flex items-center gap-1">
                          Status
                          <InfoTip label="Status">Set by AI comes from the meeting: who joined, when and for how long. Change it and it shows Set by you.</InfoTip>
                        </span>
                      </TableHead>
                      <TableHead>Note</TableHead>
                      <TableHead align="right">
                        <span className="inline-flex items-center gap-1">
                          Overall
                          <InfoTip label="Overall attendance">This student’s attendance rate across your classes in this workspace.</InfoTip>
                        </span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={r.studentId}>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <Avatar name={r.name} size="sm" decorative />
                            <div className="grid">
                              <b className="text-small text-ink">{r.name}</b>
                              <span className="text-caption text-ink-3">{r.batches.join(', ')}</span>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          {r.joinedAt ? (
                            <span className="text-small">
                              {fmt.format(new Date(r.joinedAt))}
                              {r.lateByMin !== null && r.lateByMin >= 5 && (
                                <span className="ml-1 font-semibold text-warning">+{r.lateByMin} min</span>
                              )}
                              {r.leftEarly && <span className="block text-caption text-ink-3">Left early</span>}
                            </span>
                          ) : (
                            <span className="text-small text-ink-3">{r.taken ? 'Didn’t join' : 'Not taken'}</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="grid w-36 gap-1">
                            <span className="font-mono text-caption">
                              {r.minutes}/{data.durationMin} min
                            </span>
                            <ProgressBar label={`Time in class for ${r.name}`} hideLabel value={r.minutes} max={data.durationMin} size="sm" />
                          </div>
                        </TableCell>
                        <TableCell>
                          {r.spoke ? (
                            <span className="inline-flex items-center gap-1 text-small">
                              <MessageSquare aria-hidden className="size-3.5" />
                              {Math.max(1, Math.round(r.talkSec / 60))} min
                            </span>
                          ) : (
                            <span className="text-small text-ink-3">Silent</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="grid gap-1">
                            <SegmentedControl<Status>
                              size="sm"
                              aria-label={`Status for ${r.name}`}
                              options={STATUS_OPTIONS}
                              {...(r.taken ? { value: r.status } : {})}
                              disabled={pending}
                              onValueChange={(status) =>
                                run(
                                  () => setAttendanceStatusAction({ classId: data.classId, studentId: r.studentId, status }),
                                  `${r.name} marked ${STATUS_LABEL[status].toLowerCase()}`,
                                )
                              }
                            />
                            <span className="text-caption text-ink-3">
                              {!r.taken ? 'Not taken yet' : r.source === 'teacher' ? 'Set by you' : 'Set by AI'}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Input
                            size="sm"
                            className="w-48"
                            aria-label={`Note for ${r.name}`}
                            placeholder="Add a note"
                            value={notes[r.studentId] ?? ''}
                            disabled={!r.taken}
                            onChange={(e) => setNotes((n) => ({ ...n, [r.studentId]: e.target.value }))}
                            onBlur={() => {
                              const note = notes[r.studentId] ?? '';
                              if (note === (r.note ?? '')) return;
                              run(() => setAttendanceNoteAction({ classId: data.classId, studentId: r.studentId, note }), 'Note saved');
                            }}
                          />
                        </TableCell>
                        <TableCell numeric>{r.overallRate === null ? '–' : `${r.overallRate}%`}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </div>
        </CardBody>
      </Card>

      {data.unmatched.length > 0 && (
        <Card variant="soft">
          <CardHeader
            title="People we couldn’t match"
            info="These people joined the meeting but we couldn't tell which student they are (for example a nickname or a phone). Pick the student and confirm, and their attendance updates."
            description={`${data.unmatched.length} ${data.unmatched.length === 1 ? 'person' : 'people'} in the meeting`}
            titleAs="h4"
          />
          <CardBody>
            <ul className="grid gap-3">
              {data.unmatched.map((u) => (
                <li key={u.participantId} className="flex flex-wrap items-center gap-3">
                  <Avatar name={u.name} size="sm" decorative />
                  <span className="min-w-32 flex-1 text-small">
                    <b>{u.name}</b>
                    {u.suggestedStudentId && u.confidence !== null && (
                      <span className="block text-caption text-ink-3">Looks like a {Math.round(u.confidence * 100)}% match</span>
                    )}
                  </span>
                  <Select
                    className="w-56 max-sm:w-full"
                    aria-label={`Student for ${u.name}`}
                    options={[{ value: NOBODY, label: 'Not a student' }, ...data.roster.map((s) => ({ value: s.studentId, label: s.name }))]}
                    value={picks[u.participantId] ?? NOBODY}
                    onValueChange={(v) => setPicks((p) => ({ ...p, [u.participantId]: v }))}
                  />
                  <Button
                    size="sm"
                    disabled={pending || (picks[u.participantId] ?? NOBODY) === NOBODY}
                    onClick={() => {
                      const pick = picks[u.participantId];
                      run(
                        () =>
                          confirmParticipantAction({
                            classId: data.classId,
                            participantId: u.participantId,
                            studentId: pick && pick !== NOBODY ? pick : null,
                          }),
                        'Match confirmed. Attendance updated.',
                      );
                    }}
                  >
                    Confirm
                  </Button>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
