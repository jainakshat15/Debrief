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
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui';
import { getTeacherContextFor } from '@/lib/context';
import { formatDate } from '@/lib/dates';
import type { WorkState } from '../policy';
import { classWorkGrid, listAssignmentOverview } from '../server/overview';
import { WorkStateBadge } from './work-state-badge';

/**
 * Class page "Submissions" tab (teacher, prototype `admin.html#class-grades`): the assignments set for this class,
 * how many students handed in, and a grid of every assigned student × assignment with their state and mark.
 */
export async function ClassSubmissionsTab({ classId, orgId }: { classId: string; orgId: string }) {
  const ctx = await getTeacherContextFor(orgId);
  if (!ctx.features.has('assignments')) return null;
  const now = new Date();
  const [rows, grid] = await Promise.all([
    listAssignmentOverview(ctx, { classId }, now),
    classWorkGrid(ctx, classId, now),
  ]);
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

  if (rows.length === 0) {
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

      {grid.assignments.length > 0 && grid.students.length > 0 && (
        <TableContainer stickyFirstColumn>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>
                  <span className="inline-flex items-center gap-1">
                    Student
                    <InfoTip label="About this grid">
                      Every student an assignment of this class was given to, with their state and mark. “Not
                      given” means the assignment went to other students.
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
                <TableHead align="right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {grid.students.map((s) => {
                const mine = grid.cells[s.id] ?? {};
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
                    <TableCell numeric>
                      {got}/{outOf}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Section>
  );
}
