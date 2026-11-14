import 'server-only';
import { BookOpen, Library, Paperclip, Tag, Video } from 'lucide-react';
import { notFound } from 'next/navigation';
import { Avatar, Badge, Card, Chip, Cluster, Link, Page, PageHeader, Stack } from '@/components/ui';
import { formatDateTime, formatRelative } from '@/lib/dates';
import { studentFeaturesFor } from '@/lib/features';
import { isId } from '@/lib/ids';
import { allowedKindsText, WINDOW_MESSAGES } from '../../policy';
import { studentMaterial } from '../../server/material';
import { studentAssignment, topicNamesFor } from '../../server/student';
import { studentPage } from '../page-guard';
import { FileChip } from './file-chip';
import { SubmissionPanel, type SubmissionPanelProps } from './submission-panel';
import { WorkChips } from './work-chips';
import { dueView, formatScore, isDone, marksView, statusView } from './work-view';

/** /learn/assignments/[id] — instructions, teacher files, the student's submission, grade and feedback. */
export async function StudentAssignmentDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isId(id, 'asg')) notFound();
  return studentPage(`/learn/assignments/${id}`, async (ctx) => {
    const now = new Date();
    const view = await studentAssignment(ctx, id, now);
    const { assignment: a, submission: s, state, window } = view;
    const tz = ctx.timeZone;
    // Optional integrations follow the teacher's student-side features: topics (syllabus), material (library).
    const { features } = await studentFeaturesFor({ teacherId: a.teacherId, orgId: a.orgId });
    const [topicNames, material] = await Promise.all([
      features.has('syllabus') ? topicNamesFor(a.orgId, a.topicIds) : Promise.resolve([]),
      features.has('content_library') ? studentMaterial(ctx, a.contentItemIds) : Promise.resolve([]),
    ]);
    const due = s?.extendedDueAt ?? a.dueAt;
    const graded = state === 'graded';
    const score = graded ? (s?.score ?? null) : null;

    let windowNote: SubmissionPanelProps['window'];
    if (window.open) {
      const parts: string[] = [];
      if (window.late) {
        parts.push('The deadline has passed. It will be marked late.');
        if (window.penaltyPct > 0) parts.push(`Late work loses ${window.penaltyPct}% of its marks.`);
        if (window.closesAt) parts.push(`You can hand it in until ${formatDateTime(window.closesAt, { timeZone: tz })}.`);
      }
      windowNote = { open: true, late: window.late, message: parts.length ? parts.join(' ') : null };
    } else {
      windowNote = { open: false, late: false, message: WINDOW_MESSAGES[window.reason] };
    }

    let policyNote: string | null = null;
    if (!due || !window.open || window.late) policyNote = null;
    else if (a.allowLate) {
      const until = a.lateUntil ? ` until ${formatDateTime(a.lateUntil, { timeZone: tz })}` : '';
      policyNote =
        a.latePenaltyPct > 0
          ? `Late work is accepted${until}, with ${a.latePenaltyPct}% off the marks.`
          : `Late work is accepted${until}.`;
    } else policyNote = 'Late work isn’t accepted after the deadline.';

    const panel: SubmissionPanelProps = {
      assignmentId: a.id,
      teacherName: view.teacherName,
      allowText: a.allowText,
      allowFiles: a.allowFiles,
      limits: { allowFiles: a.allowFiles, maxFiles: a.maxFiles, maxFileMb: a.maxFileMb, fileKinds: a.fileKinds },
      limitsText: a.allowFiles
        ? `${allowedKindsText(a.fileKinds)} · up to ${a.maxFileMb} MB each · max ${a.maxFiles} file${a.maxFiles === 1 ? '' : 's'}`
        : null,
      window: windowNote,
      submission:
        s && (s.status === 'submitted' || s.status === 'graded' || s.status === 'returned') && s.submittedAt
          ? {
              status: s.status,
              text: s.text ?? '',
              files: view.submittedFiles,
              submittedAgo: formatRelative(s.submittedAt, now),
              late: s.late,
              attempts: s.attempts,
            }
          : null,
      needsOpen: !s?.openedAt,
      returnedFeedback: s?.status === 'returned' ? (s.feedback ?? '') : null,
      grade:
        graded && s
          ? {
              scoreLabel: `${formatScore(s.score ?? 0)}/${a.marks}`,
              feedback: s.feedback ?? '',
              penaltyPct: s.late ? s.penaltyPct : 0,
              rawLabel: s.rawScore !== null && s.late && s.penaltyPct > 0 ? formatScore(s.rawScore) : null,
              regradePending: Boolean(s.regradeRequestedAt && !s.regradeResolvedAt),
            }
          : null,
    };

    return (
      <Page width="narrow">
        <PageHeader
          backHref="/learn/assignments"
          backLabel="All assignments"
          title={a.title}
          meta={
            <WorkChips
              status={statusView(state, score, a.marks)}
              difficulty={a.difficulty}
              due={dueView(due, isDone(state), now, tz)}
              marks={marksView(a.marks, score)}
            />
          }
        />
        <Card>
          <Stack gap="lg">
            <Cluster gap="md" align="center">
              <Cluster gap="sm" align="center">
                <Avatar name={view.teacherName} size="sm" decorative />
                <span className="text-small font-medium text-ink">{view.teacherName}</span>
              </Cluster>
              {view.classTitle ? (
                <Badge tone="accent" icon={<Video aria-hidden />}>
                  {view.classTitle}
                </Badge>
              ) : null}
              {s?.extendedDueAt ? (
                <Badge tone="info">Your teacher gave you until {formatDateTime(s.extendedDueAt, { timeZone: tz })}</Badge>
              ) : null}
            </Cluster>
            {topicNames.length > 0 && (
              <Cluster gap="xs" aria-label="Topics">
                {topicNames.map((t) => (
                  <Badge key={t} variant="outline" icon={<Tag aria-hidden />}>
                    {t}
                  </Badge>
                ))}
              </Cluster>
            )}
            {a.instructions ? (
              <p className="text-body whitespace-pre-wrap text-ink-2">{a.instructions}</p>
            ) : (
              <p className="text-small text-ink-3">No instructions. Ask your teacher if anything is unclear.</p>
            )}
            {view.attachments.length > 0 && (
              <Stack gap="sm">
                <span className="eyebrow">Files from your teacher</span>
                <Cluster gap="sm">
                  {view.attachments.map((f) => (
                    <FileChip key={f.id} id={f.id} filename={f.filename} sizeBytes={f.sizeBytes} />
                  ))}
                </Cluster>
              </Stack>
            )}
            {material.length > 0 && (
              <Stack gap="sm">
                <span className="eyebrow">Study material</span>
                <Cluster gap="sm">
                  {material.map((m) => (
                    <Chip key={m.id} icon={<Library aria-hidden />}>
                      <Link href={m.href} variant="inherit">
                        {m.title}
                      </Link>
                      <span className="text-ink-3"> · {m.typeLabel}</span>
                    </Chip>
                  ))}
                </Cluster>
              </Stack>
            )}
            <Cluster gap="md" className="text-small text-ink-3">
              <span className="inline-flex items-center gap-1.5">
                <Paperclip aria-hidden className="size-4" />
                {a.allowText && a.allowFiles
                  ? 'Type your answer, upload files, or both'
                  : a.allowText
                    ? 'Type your answer'
                    : 'Upload files'}
              </span>
              {policyNote && (
                <span className="inline-flex items-center gap-1.5">
                  <BookOpen aria-hidden className="size-4" />
                  {policyNote}
                </span>
              )}
            </Cluster>
          </Stack>
        </Card>
        <SubmissionPanel {...panel} />
      </Page>
    );
  });
}
