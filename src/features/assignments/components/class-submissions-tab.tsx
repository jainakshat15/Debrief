import 'server-only';
import { FileText, Plus } from 'lucide-react';
import Link from 'next/link';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  InfoTip,
  Section,
  Stat,
  StatGrid,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui';
import { getTeacherContextFor } from '@/lib/context';
import { formatDate } from '@/lib/dates';
import { CONTENT_TYPE_META } from '@/features/content_library';
import type { WorkState } from '../policy';
import { classCompletion, type CompletionState } from '../server/class-progress';
import { RemindButton } from './assignment-actions';
import { classWorkGrid, listAssignmentOverview } from '../server/overview';
import { WorkStateBadge } from './work-state-badge';

const HANDED_IN = new Set<WorkState>(['submitted', 'late', 'graded']);
const OWING = new Set<WorkState>(['assigned', 'missing', 'returned']);
const COMPLETION_TONE: Record<CompletionState, 'success' | 'warning' | 'neutral'> = {
  done: 'success',
  opened: 'warning',
  not_started: 'neutral',
};
const SUMMARY_LABEL: Record<CompletionState, string> = {
  done: 'Read',
  opened: 'Opened',
  not_started: 'Not read',
};
const CONTENT_LABEL: Record<CompletionState, string> = {
  done: 'Done',
  opened: 'Opened',
  not_started: 'Not opened',
};
const pct = (n: number, of: number) => `${of ? Math.round((n / of) * 100) : 0}%`;

/**
 * Class page "Submissions" tab (teacher, prototype `admin.html#class-grades`): the assignments set for this class,
 * how many students handed in, and a grid of every assigned student × assignment with their state and mark.
 */
export async function ClassSubmissionsTab({ classId, orgId }: { classId: string; orgId: string }) {
  const ctx = await getTeacherContextFor(orgId);
  if (!ctx.features.has('assignments')) return null;
  const now = new Date();
  const [rows, grid, completion] = await Promise.all([
    listAssignmentOverview(ctx, { classId }, now),
    classWorkGrid(ctx, classId, now),
    classCompletion(ctx, classId),
  ]);
  const byId = new Map([...grid.students, ...completion.students].map((st) => [st.id, st.name]));
  const students = [...byId.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((x, y) => x.name.localeCompare(y.name));
  const columnCount = grid.assignments.length + completion.columns.length;
  const newHref = `/teach/assignments/new?classId=${encodeURIComponent(classId)}`;
  const sent = rows.filter((r) => r.status !== 'draft');
  const graded = sent.filter((r) => r.averagePercent !== null);
  const average = graded.length
    ? Math.round(graded.reduce((t, r) => t + (r.averagePercent ?? 0), 0) / graded.length)
    : null;
  const toGrade = sent.reduce((t, r) => t + r.toGrade, 0);
  const cells = Object.values(grid.cells).flatMap((byAssignment) => Object.values(byAssignment));
  const missed = cells.filter((c) => c.state === 'missing').length;

  const actions = (
    <Button asChild size="sm" variant="secondary" iconLeft={<Plus aria-hidden />}>
      <Link href={newHref}>New assignment</Link>
    </Button>
  );

  if (rows.length === 0 && completion.columns.length === 0) {
    return (
      <Section
        title="Submissions"
        description="Assignments set for this class and who handed them in."
        actions={actions}
      >
        <Card>
          <EmptyState
            icon={<FileText aria-hidden />}
            title="No assignments for this class yet"
            description="Set an assignment for this class and track who handed it in, what’s waiting for your grade and who missed the deadline."
            action={
              <Button asChild size="sm">
                <Link href={newHref}>New assignment</Link>
              </Button>
            }
          />
        </Card>
      </Section>
    );
  }

  return (
    <Section
      title="Submissions"
      description="Assignments set for this class and who handed them in."
      actions={actions}
    >
      <StatGrid>
        <Stat
          label="Assignments sent"
          value={sent.length}
          hint={rows.length > sent.length ? `${rows.length - sent.length} draft` : undefined}
        />
        <Stat
          label="Average score"
          value={average === null ? '—' : `${average}%`}
          hint="of graded work"
          info="The average mark of graded work across this class’s assignments, as a percentage of the marks."
        />
        <Stat
          label="Waiting for your grade"
          value={toGrade}
          hint="handed in, not graded yet"
          href={toGrade ? '/teach/grading' : undefined}
          tone={toGrade ? 'warning' : undefined}
        />
        <Stat
          label="Missed deadlines"
          value={missed}
          hint="past the deadline, nothing handed in"
          tone={missed ? 'danger' : undefined}
        />
      </StatGrid>

      {rows.length > 0 && (
        <div className="grid gap-2">
          {rows.map((r) => (
            <Card key={r.id} padding="sm" className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <FileText aria-hidden className="size-5 shrink-0 text-ink-3" />
              <div className="grid min-w-0 flex-1 gap-0.5">
                <Link
                  href={`/teach/assignments/${r.id}`}
                  className="font-semibold text-ink hover:underline focus-visible:focus-ring"
                >
                  {r.title}
                </Link>
                <span className="text-small text-ink-3">
                  {r.status === 'draft'
                    ? 'Draft · not sent yet'
                    : `${r.handedIn}/${r.assigned} handed in${r.toGrade ? ` · ${r.toGrade} to grade` : ''}`}
                  {r.dueAt ? ` · Due ${formatDate(r.dueAt, { timeZone: ctx.timeZone })}` : ''}
                  {` · ${r.marks} marks`}
                </span>
              </div>
              {r.status === 'closed' && <Badge tone="neutral">Closed</Badge>}
              {r.toGrade > 0 && (
                <Button asChild size="sm">
                  <Link href={`/teach/assignments/${r.id}`}>Grade</Link>
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}

      {columnCount > 0 && students.length > 0 && (
        <TableContainer stickyFirstColumn>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>
                  <span className="inline-flex items-center gap-1">
                    Student
                    <InfoTip label="About this grid">
                      Every student this class’s work went to. Assignments show the hand-in state and mark;
                      the summary shows whether they read it; shared content shows Opened or Done. “Not given”
                      means it went to other students.
                    </InfoTip>
                  </span>
                </TableHead>
                {grid.assignments.map((a) => (
                  <TableHead key={a.id}>
                    <span className="grid gap-0.5">
                      <span className="max-w-[14rem] truncate">{a.title}</span>
                      <span className="text-caption font-normal normal-case text-ink-3">
                        {a.marks} marks
                        {a.dueAt ? ` · ${formatDate(a.dueAt, { timeZone: ctx.timeZone })}` : ''}
                      </span>
                    </span>
                  </TableHead>
                ))}
                {completion.columns.map((c) => (
                  <TableHead key={c.id}>
                    <span className="grid gap-0.5">
                      <span className="max-w-[14rem] truncate">{c.title}</span>
                      <span className="text-caption font-normal normal-case text-ink-3">
                        {c.kind === 'summary'
                          ? 'Summary'
                          : c.type
                            ? CONTENT_TYPE_META[c.type].label
                            : 'Content'}
                        {c.dueAt ? ` · ${formatDate(c.dueAt, { timeZone: ctx.timeZone })}` : ''}
                      </span>
                    </span>
                  </TableHead>
                ))}
                {grid.assignments.length > 0 && <TableHead align="right">Total</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {students.map((s) => {
                const mine = grid.cells[s.id] ?? {};
                const done = completion.cells[s.id] ?? {};
                let got = 0;
                let outOf = 0;
                for (const a of grid.assignments) {
                  const c = mine[a.id];
                  if (!c) continue;
                  outOf += a.marks;
                  got += c.score ?? 0;
                }
                return (
                  <TableRow key={s.id}>
                    <TableCell>
                      <span className="flex items-center gap-2">
                        <Avatar name={s.name} size="sm" decorative />
                        <span className="font-medium">{s.name}</span>
                      </span>
                    </TableCell>
                    {grid.assignments.map((a) => {
                      const c = mine[a.id];
                      return (
                        <TableCell key={a.id}>
                          {!c ? (
                            <span className="text-ink-3">Not given</span>
                          ) : c.state === 'graded' && c.score !== null ? (
                            <Badge tone="success">
                              <span className="tabular">
                                {c.score}/{a.marks}
                              </span>
                            </Badge>
                          ) : (
                            <WorkStateBadge state={c.state as WorkState} />
                          )}
                        </TableCell>
                      );
                    })}
                    {completion.columns.map((col) => {
                      const st = done[col.id];
                      return (
                        <TableCell key={col.id}>
                          {!st ? (
                            <span className="text-ink-3">Not given</span>
                          ) : (
                            <Badge tone={COMPLETION_TONE[st]}>
                              {col.kind === 'summary' ? SUMMARY_LABEL[st] : CONTENT_LABEL[st]}
                            </Badge>
                          )}
                        </TableCell>
                      );
                    })}
                    {grid.assignments.length > 0 && (
                      <TableCell numeric>
                        {got}/{outOf}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell>
                  <span className="text-small text-ink-3">Work done</span>
                </TableCell>
                {grid.assignments.map((a) => {
                  const given = students.flatMap((s) => grid.cells[s.id]?.[a.id] ?? []);
                  const handed = given.filter((c) => HANDED_IN.has(c.state)).length;
                  const toRemind = students.filter((s) => {
                    const c = grid.cells[s.id]?.[a.id];
                    return c !== undefined && OWING.has(c.state) && !c.remindedToday;
                  });
                  return (
                    <TableCell key={a.id}>
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-small tabular">{pct(handed, given.length)}</span>
                        {a.status === 'shared' && (!a.dueAt || a.dueAt > now) && toRemind.length > 0 && (
                          <RemindButton
                            id={a.id}
                            owing={toRemind.length}
                            studentIds={toRemind.map((s) => s.id)}
                            label={`Remind ${toRemind.length}`}
                            variant="ghost"
                            accessibleLabel={`Remind ${toRemind.length} students about ${a.title}`}
                          />
                        )}
                      </span>
                    </TableCell>
                  );
                })}
                {completion.columns.map((col) => {
                  const states = students.flatMap((s) => completion.cells[s.id]?.[col.id] ?? []);
                  return (
                    <TableCell key={col.id}>
                      <span className="text-small tabular">
                        {pct(states.filter((x) => x === 'done').length, states.length)}
                      </span>
                    </TableCell>
                  );
                })}
                {grid.assignments.length > 0 && <TableCell />}
              </TableRow>
            </TableFooter>
          </Table>
        </TableContainer>
      )}
    </Section>
  );
}
