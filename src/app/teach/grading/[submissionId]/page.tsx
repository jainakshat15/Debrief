import { Download, FileText } from 'lucide-react';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Cluster,
  EmptyState,
  Grid,
  Page,
  PageHeader,
  Stack,
} from '@/components/ui';
import { formatBytes } from '@/components/ui/file-dropzone';
import { shortAgo } from '@/features/assignments/components/format';
import { GradeForm } from '@/features/assignments/components/grade-form';
import { teacherPage } from '@/features/assignments/components/page-guard';
import { DetailSkeleton } from '@/features/assignments/components/skeletons';
import { WorkStateBadge } from '@/features/assignments/components/work-state-badge';
import { workState } from '@/features/assignments/policy';
import { submissionForGrading } from '@/features/assignments/server/grading';
import { formatDateTime } from '@/lib/dates';

export const metadata: Metadata = { title: 'Grade work' };

type Params = Promise<{ submissionId: string }>;

export default function GradeSubmissionPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<DetailSkeleton backHref="/teach/grading" backLabel="Work to grade" />}>
      <Content params={params} />
    </Suspense>
  );
}

function isImage(mime: string) {
  return ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(mime);
}

async function Content({ params }: { params: Params }) {
  const { submissionId } = await params;
  return teacherPage(`/teach/grading/${submissionId}`, async (ctx) => {
    const now = new Date();
    const d = await submissionForGrading(ctx, submissionId);
    const { submission: s, assignment: a, student } = d;
    const state = workState(a, s, now);
    const regradeOpen = Boolean(s.regradeRequestedAt && !s.regradeResolvedAt);
    const canGrade = s.status === 'submitted' || s.status === 'graded';
    return (
      <Page width="wide">
        <PageHeader
          backHref={`/teach/assignments/${a.id}`}
          backLabel={a.title}
          eyebrow={d.position.total > 1 ? `Submission ${d.position.index} of ${d.position.total}` : undefined}
          title={`Grade · ${student.name}`}
          description={
            <>
              {a.title}
              {s.submittedAt ? ` · submitted ${shortAgo(s.submittedAt, now)}` : ''}
              {s.late && <strong className="text-danger"> · late</strong>}
            </>
          }
          meta={
            <Cluster gap="sm">
              <WorkStateBadge state={state} late={s.late} />
              {s.attempts > 1 && <Badge tone="neutral">Handed in {s.attempts} times</Badge>}
            </Cluster>
          }
        />
        <Grid cols="main">
          <Stack gap="md">
            {regradeOpen && (
              <Alert tone="info" title={`${student.name.split(' ')[0]} asked for a regrade`}>
                {s.regradeReason}
              </Alert>
            )}
            {s.status === 'returned' && (
              <Alert tone="info" title="Returned for a redo">
                Waiting for {student.name.split(' ')[0]} to hand it in again.
              </Alert>
            )}
            <Card>
              <CardHeader
                title="Answer"
                description={s.submittedAt ? `Handed in ${formatDateTime(s.submittedAt, { timeZone: ctx.timeZone })}` : undefined}
              />
              {s.text ? (
                <div className="whitespace-pre-wrap rounded-sm bg-surface-2 p-4 text-body text-ink">{s.text}</div>
              ) : (
                <p className="text-ink-3">(no text)</p>
              )}
            </Card>
            <Card>
              <CardHeader title="Files" />
              {d.files.length === 0 ? (
                <EmptyState size="compact" icon={<FileText aria-hidden />} title="No files" description="This student typed their answer only." />
              ) : (
                <Stack gap="lg">
                  {d.files.map((f) => (
                    <Stack key={f.id} gap="sm">
                      <Cluster justify="between">
                        <span className="flex min-w-0 items-center gap-1.5 font-semibold text-ink">
                          <FileText aria-hidden className="size-4 shrink-0 text-ink-3" />
                          <span className="truncate">{f.filename}</span>
                          <span className="font-normal text-small text-ink-3">{formatBytes(f.sizeBytes)}</span>
                        </span>
                        <Button asChild size="sm" variant="secondary" iconLeft={<Download aria-hidden />}>
                          <a href={`/api/files/${f.id}?disposition=attachment`}>Download</a>
                        </Button>
                      </Cluster>
                      {isImage(f.mimeType) && (
                        // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived file URL
                        <img
                          src={`/api/files/${f.id}?disposition=inline`}
                          alt={`${f.filename}, handed in by ${student.name}`}
                          className="max-h-[70vh] w-full rounded-sm border border-line object-contain"
                        />
                      )}
                      {f.mimeType === 'application/pdf' && (
                        <iframe
                          src={`/api/files/${f.id}?disposition=inline`}
                          title={`${f.filename} (preview)`}
                          className="h-[70vh] w-full rounded-sm border border-line bg-surface"
                        />
                      )}
                    </Stack>
                  ))}
                </Stack>
              )}
            </Card>
          </Stack>
          <GradeForm
            submissionId={s.id}
            studentName={student.name}
            marks={a.marks}
            rubric={a.rubric}
            rawScore={s.rawScore}
            rubricScores={s.rubricScores}
            feedback={s.feedback ?? ''}
            late={s.late}
            penaltyPct={s.penaltyPct}
            graded={s.status === 'graded'}
            canGrade={canGrade}
            nextHref={d.nextToGradeId ? `/teach/grading/${d.nextToGradeId}` : null}
            doneHref={`/teach/assignments/${a.id}`}
          />
        </Grid>
      </Page>
    );
  });
}
