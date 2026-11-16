import { Award, BookOpen, Clock, FileText, Users, Video } from 'lucide-react';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import {
  Badge,
  Card,
  CardHeader,
  Chip,
  Cluster,
  DifficultyBadge,
  Grid,
  Link,
  Meter,
  Page,
  PageHeader,
  Section,
  Stack,
  Stat,
} from '@/components/ui';
import { AssignmentActions, RemindButton } from '@/features/assignments/components/assignment-actions';
import { plural, shortAgo } from '@/features/assignments/components/format';
import { teacherPage } from '@/features/assignments/components/page-guard';
import { DetailSkeleton } from '@/features/assignments/components/skeletons';
import { SubmissionsTable, type SubmissionRowView } from '@/features/assignments/components/submissions-table';
import { allowedKindsText } from '@/features/assignments/policy';
import { teacherMaterial } from '@/features/assignments/server/material';
import { remindedToday } from '@/features/assignments/server/reminders';
import { timeZoneNote } from '@/features/assignments/zoned-time';
import {
  attachmentsOf,
  classSummaries,
  getAssignmentDetail,
  studentBatchNames,
  taughtBatchNames,
} from '@/features/assignments/server/teacher';
import { formatDateTime } from '@/lib/dates';

export const metadata: Metadata = { title: 'Assignment' };

type Params = Promise<{ id: string }>;

export default function AssignmentPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Params }) {
  const { id } = await params;
  return teacherPage(`/teach/assignments/${id}`, async (ctx) => {
    const now = new Date();
    const d = await getAssignmentDetail(ctx, id, now);
    const a = d.assignment;
    const fileIds = d.rows.flatMap((r) => r.submission?.fileIds ?? []);
    const [batchNames, classes, subFiles, audienceBatches, material] = await Promise.all([
      studentBatchNames(
        ctx,
        d.rows.map((r) => r.student.id),
      ),
      classSummaries(ctx, a.classId ? [a.classId] : []),
      attachmentsOf(ctx.orgId, fileIds),
      taughtBatchNames(ctx, d.batchIds),
      teacherMaterial(ctx, a.contentItemIds),
    ]);
    const fileName = new Map(subFiles.map((f) => [f.id, f.filename]));
    const tz = { timeZone: ctx.timeZone };
    const cls = a.classId ? classes[a.classId] : undefined;

    const rows: SubmissionRowView[] = d.rows.map(({ student, submission: s, state }) => ({
      studentId: student.id,
      name: student.name,
      batches: batchNames[student.id] ?? [],
      state,
      late: s?.late ?? false,
      submissionId: s && s.status !== 'opened' ? s.id : null,
      submittedAgo: s?.submittedAt ? shortAgo(s.submittedAt, now) : null,
      submittedAt: s?.submittedAt?.toISOString() ?? null,
      files: (s?.fileIds ?? []).map((fid) => ({ id: fid, name: fileName.get(fid) ?? 'File' })),
      hasText: Boolean(s?.text),
      score: s?.status === 'graded' ? s.score : null,
      extendedDueLabel: s?.extendedDueAt ? formatDateTime(s.extendedDueAt, tz) : null,
      extendedDueAt: s?.extendedDueAt?.toISOString() ?? null,
      regrade: Boolean(s?.regradeRequestedAt && !s.regradeResolvedAt),
      remindedToday: remindedToday(s?.remindedAt, now, ctx.timeZone),
    }));

    const handedIn = d.counts.submitted + d.counts.late + d.counts.graded;
    const owing = d.counts.assigned - handedIn;
    const audience = [
      ...audienceBatches,
      ...(d.studentIds.length ? [plural(d.studentIds.length, 'student')] : []),
    ].join(', ');
    const submitWays = [a.allowText ? 'a typed answer' : null, a.allowFiles ? 'files' : null].filter(Boolean).join(' and ');

    return (
      <Page>
        <PageHeader
          backHref="/teach/assignments"
          backLabel="All assignments"
          title={a.title}
          meta={
            <Cluster gap="sm">
              <Chip icon={<FileText aria-hidden />}>Assignment</Chip>
              {a.status === 'draft' && <Badge tone="warning">Draft · students can’t see it yet</Badge>}
              {a.status === 'closed' && <Badge tone="neutral">Closed</Badge>}
              {a.difficulty && ctx.features.has('difficulty') && <DifficultyBadge level={a.difficulty} />}
              {cls ? (
                <Chip icon={<Video aria-hidden />}>
                  <Link href={`/teach/classes/${a.classId}`} variant="inherit">
                    {cls.title}
                  </Link>
                </Chip>
              ) : (
                <Chip icon={<BookOpen aria-hidden />}>No class</Chip>
              )}
              <Chip icon={<Clock aria-hidden />}>
                {a.dueAt ? `Due ${formatDateTime(a.dueAt, tz)}` : 'No deadline'}
              </Chip>
              <Chip tone="info" icon={<Award aria-hidden />}>
                {a.marks} marks
              </Chip>
              {audience && <Chip icon={<Users aria-hidden />}>{audience}</Chip>}
            </Cluster>
          }
          actions={<AssignmentActions id={a.id} status={a.status} assigned={d.counts.assigned} />}
        />

        <Grid cols="main">
          <Card>
            <CardHeader title="Instructions" />
            <Stack gap="md">
              {a.instructions ? (
                <p className="whitespace-pre-wrap text-body text-ink-2">{a.instructions}</p>
              ) : (
                <p className="text-ink-3">No instructions. Edit the assignment to add some.</p>
              )}
              {d.attachments.length > 0 && (
                <Cluster gap="sm">
                  {d.attachments.map((f) => (
                    <Chip key={f.id} icon={<FileText aria-hidden />}>
                      <a className="no-underline hover:underline" href={`/api/files/${f.id}?disposition=attachment`}>
                        {f.filename}
                      </a>
                    </Chip>
                  ))}
                </Cluster>
              )}
              {material.length > 0 && (
                <Stack gap="sm">
                  <span className="eyebrow">Study material</span>
                  <Cluster gap="sm">
                    {material.map((m) => (
                      <Chip key={m.id} icon={<BookOpen aria-hidden />}>
                        <Link href={m.href} variant="inherit">
                          {m.title}
                        </Link>
                        <span className="sr-only"> ({m.typeLabel})</span>
                      </Chip>
                    ))}
                  </Cluster>
                </Stack>
              )}
              <ul className="grid gap-1 text-small text-ink-3">
                <li>Students can submit {submitWays}.</li>
                {a.allowFiles && (
                  <li>
                    Up to {plural(a.maxFiles, 'file')}, {a.maxFileMb} MB each · {allowedKindsText(a.fileKinds)}.
                  </li>
                )}
                <li>
                  {a.allowLate
                    ? `Late work is accepted${a.lateUntil ? ` until ${formatDateTime(a.lateUntil, tz)}` : ''}${
                        a.latePenaltyPct ? ` with ${a.latePenaltyPct}% off` : ' with no penalty'
                      }.`
                    : 'Late work isn’t accepted.'}
                </li>
                {a.remindAt && a.status !== 'draft' && (
                  <li>
                    {a.remindAt.getTime() > now.getTime()
                      ? `A reminder goes to students who haven’t handed in on ${formatDateTime(a.remindAt, tz)}.`
                      : a.lastRemindedAt
                        ? `Last reminder sent ${shortAgo(a.lastRemindedAt, now)}.`
                        : 'The automatic reminder time has passed.'}
                  </li>
                )}
                {a.rubric?.length ? (
                  <li>Rubric: {a.rubric.map((c) => `${c.label} (${c.points})`).join(' · ')}</li>
                ) : null}
              </ul>
            </Stack>
          </Card>
          <Stack gap="md">
            <Stat
              label="Submitted"
              value={`${handedIn} / ${d.counts.assigned}`}
              hint={`${d.counts.assigned ? Math.round((handedIn / d.counts.assigned) * 100) : 0}% handed in`}
            />
            <Meter
              label="Handed in"
              hideLabel
              size="sm"
              value={handedIn}
              max={Math.max(1, d.counts.assigned)}
              valueText={`${handedIn} of ${d.counts.assigned}`}
            />
            <Stat
              label="To grade"
              value={d.counts.toGrade}
              tone={d.counts.toGrade ? 'warning' : undefined}
              hint="handed in, waiting for your mark"
              href={d.counts.toGrade ? '/teach/grading' : undefined}
            />
            <Stat
              label="Missed"
              value={d.counts.missing}
              tone={d.counts.missing ? 'danger' : undefined}
              hint="the deadline passed without it"
              info="Students whose deadline (or extension) has passed and who haven’t handed anything in."
            />
          </Stack>
        </Grid>

        <Section
          title="Submissions"
          actions={a.status === 'published' ? <RemindButton id={a.id} owing={owing} /> : undefined}
        >
          <SubmissionsTable
            assignmentId={a.id}
            rows={rows}
            marks={a.marks}
            dueAt={a.dueAt?.toISOString() ?? null}
            shared={a.status !== 'draft'}
            canRemind={a.status === 'published'}
            timeZone={ctx.timeZone}
            timeZoneNote={timeZoneNote(ctx.timeZone, now)}
          />
        </Section>
      </Page>
    );
  });
}
