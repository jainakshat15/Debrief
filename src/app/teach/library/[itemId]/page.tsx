import { BarChart3, Users } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  DifficultyBadge,
  EmptyState,
  Page,
  PageHeader,
  SkeletonPage,
  StatusBadge,
  WhatsAppButton,
} from '@/components/ui';
import { GenerationProgress, RefineMenu } from '@/features/ai_content/ui';
import { ContentBodyView } from '@/features/content_library/components/content-body-view';
import { ContentTypeBadge } from '@/features/content_library/components/content-type-badge';
import { ItemActions } from '@/features/content_library/components/item-detail';
import { formatShortDate, shareNote } from '@/features/content_library/components/types';
import { CONTENT_SOURCE_LABELS, LIBRARY_STATUS } from '@/features/content_library/lib/content-types';
import { loadOr, teacherPage } from '@/features/content_library/page-guards';
import { teacherBatches } from '@/features/content_library/server/audience';
import { flagsOf } from '@/features/content_library/server/dto';
import { getItemDetail, loadSyllabusTree } from '@/features/content_library/server/items';
import { levelOf } from '@/features/difficulty';

export const metadata: Metadata = { title: 'Content' };

export default function ItemRoute(props: PageProps<'/teach/library/[itemId]'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <ItemPage params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

const STUDENT_STATUS = {
  done: { label: 'Done', tone: 'success' },
  opened: { label: 'Opened', tone: 'info' },
  not_opened: { label: 'Not opened', tone: 'neutral' },
} as const;

async function ItemPage({
  params,
  searchParams,
}: {
  params: PageProps<'/teach/library/[itemId]'>['params'];
  searchParams: PageProps<'/teach/library/[itemId]'>['searchParams'];
}) {
  const { itemId } = await params;
  const sp = await searchParams;
  const guard = await teacherPage(`/teach/library/${itemId}`, ['content_library']);
  if (!guard.ok) return guard.node;
  const { ctx } = guard;
  const loaded = await loadOr(() => getItemDetail(ctx, itemId), 'teacher');
  if (!loaded.ok) return loaded.node;
  const { item, shares, classTitle, topicNames, fileName } = loaded.data;
  const flags = flagsOf(ctx);
  const [batches, syllabus] = await Promise.all([teacherBatches(ctx), loadSyllabusTree(ctx)]);
  const gen = item.generation;
  const generating =
    gen?.state === 'queued' || gen?.state === 'running' || gen?.state === 'failed' || gen?.state === 'skipped'
      ? gen.state
      : null;
  const status = item.status === 'draft' ? 'draft' : shares.length ? 'shared' : 'notshared';
  const level = flags.difficultyOn ? levelOf(item.difficulty) : null;
  const tz = ctx.timeZone;
  const crumb = (() => {
    const s = syllabus.subjects.find((x) => x.id === item.subjectId);
    const c = s?.chapters.find((x) => x.id === item.chapterId);
    return [s?.name, c?.name].filter(Boolean).join(' › ');
  })();
  const isQuiz = item.type === 'quiz';
  const existing = shares.map((s) => ({
    id: s.id,
    label: s.label,
    audienceKind: s.audienceKind,
    opensAt: s.opensAt?.toISOString() ?? null,
    dueAt: s.dueAt?.toISOString() ?? null,
  }));
  const canRefine =
    flags.aiOn && !generating && item.type !== 'file' && item.type !== 'link' && (!isQuiz || flags.quizzesOn);

  return (
    <Page width="wide">
      <PageHeader
        backHref="/teach/library"
        backLabel="Content library"
        eyebrow={crumb || 'Not linked to the syllabus'}
        title={item.title}
        meta={
          <span className="flex flex-wrap items-center gap-1.5">
            <ContentTypeBadge type={item.type} />
            {level ? <DifficultyBadge level={level} /> : null}
            <Badge tone={LIBRARY_STATUS[status].tone} title={LIBRARY_STATUS[status].tip}>
              {LIBRARY_STATUS[status].label}
            </Badge>
            {item.source === 'ai' ? <Badge tone="accent">Made by AI</Badge> : null}
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canRefine ? <RefineMenu itemId={item.id} /> : null}
            {isQuiz ? (
              <Button asChild iconLeft={<BarChart3 aria-hidden />}>
                <Link href={`/teach/quizzes/${item.id}`}>Results</Link>
              </Button>
            ) : null}
            {status === 'shared' && flags.portalOn && !generating ? (
              <WhatsAppButton
                title={item.title}
                note={shareNote(isQuiz, existing, tz)}
                path={`/learn/${isQuiz ? 'quizzes' : 'content'}/${item.id}`}
              />
            ) : null}
            <ItemActions
              item={{
                id: item.id,
                type: item.type,
                title: item.title,
                classId: item.classId,
                subjectId: item.subjectId,
                chapterId: item.chapterId,
                topicIds: item.topicIds,
              }}
              batches={batches}
              syllabus={syllabus}
              existing={existing}
              autoShare={sp.share === '1'}
              canEdit={!generating || generating === 'failed' || generating === 'skipped'}
            />
          </div>
        }
      />

      {generating && flags.aiOn ? (
        <GenerationProgress
          itemId={item.id}
          state={generating}
          progress={gen?.progress ?? 0}
          message={gen?.message ?? null}
          error={gen?.error ?? null}
        />
      ) : null}
      {item.source === 'ai' && !generating ? (
        <Callout tone="ai" title="Made by AI">
          Check it before sharing. Edit anything, or use Refine with AI to change the whole thing.
        </Callout>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader title="Preview" description={item.description ?? undefined} />
          <CardBody>
            {generating === 'queued' || generating === 'running' ? (
              <p className="text-small text-ink-3">The preview appears when the AI finishes.</p>
            ) : (
              <ContentBodyView body={item.body} fileId={item.fileId} fileName={fileName} mode="preview" />
            )}
          </CardBody>
        </Card>
        <div className="grid content-start gap-5">
          <Card>
            <CardHeader title="Where it’s used" />
            <CardBody>
              <dl className="grid grid-cols-[90px_minmax(0,1fr)] gap-x-3 gap-y-2 text-small">
                <dt className="text-ink-3">Class</dt>
                <dd>
                  {item.classId && classTitle ? (
                    <Link
                      className="font-semibold text-accent-ink hover:underline"
                      href={`/teach/classes/${item.classId}`}
                    >
                      {classTitle}
                    </Link>
                  ) : (
                    'Not in a class'
                  )}
                </dd>
                <dt className="text-ink-3">Topics</dt>
                <dd className="flex flex-wrap gap-1">
                  {topicNames.length
                    ? topicNames.map((t) => (
                        <Badge key={t} tone="neutral" variant="outline">
                          {t}
                        </Badge>
                      ))
                    : 'None'}
                </dd>
                <dt className="text-ink-3">Source</dt>
                <dd>{CONTENT_SOURCE_LABELS[item.source]}</dd>
              </dl>
            </CardBody>
          </Card>
          <Card>
            <CardHeader
              title="Shared with"
              info={
                isQuiz
                  ? 'Done means the student finished at least one attempt.'
                  : 'Opened means they looked at it; done means they marked it complete.'
              }
            />
            <CardBody className="grid gap-4">
              {shares.length === 0 ? (
                <EmptyState
                  size="compact"
                  icon={<Users aria-hidden />}
                  title="Not shared yet"
                  description="Share it with a batch so students see it."
                />
              ) : (
                shares.map((s) => {
                  const done = s.students.filter((p) => p.status === 'done').length;
                  return (
                    <section key={s.id} className="grid gap-2">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-semibold text-ink">{s.label}</span>
                        <span className="text-caption text-ink-3">
                          {done}/{s.students.length} done
                          {s.dueAt
                            ? ` · ${isQuiz ? 'closes' : 'due'} ${formatShortDate(s.dueAt.toISOString(), tz)}`
                            : ''}
                          {s.opensAt && s.opensAt > new Date()
                            ? ` · opens ${formatShortDate(s.opensAt.toISOString(), tz)}`
                            : ''}
                        </span>
                      </div>
                      {s.message ? <p className="text-small text-ink-2">“{s.message}”</p> : null}
                      <ul className="grid gap-1">
                        {s.students.map((p) => (
                          <li key={p.id} className="flex items-center justify-between gap-2 text-small">
                            <span className="truncate text-ink">{p.name}</span>
                            <StatusBadge
                              status={p.status}
                              map={{ [p.status]: STUDENT_STATUS[p.status] }}
                              size="sm"
                            />
                          </li>
                        ))}
                        {s.students.length === 0 ? (
                          <li className="text-small text-ink-3">Nobody in this batch yet.</li>
                        ) : null}
                      </ul>
                    </section>
                  );
                })
              )}
            </CardBody>
          </Card>
          {gen?.history.length ? (
            <Card>
              <CardHeader title="AI changes" />
              <CardBody>
                <ol className="grid gap-1 text-small text-ink-2">
                  {gen.history.map((h, i) => (
                    <li key={i}>
                      {h.prompt} <span className="text-ink-3">· {formatShortDate(h.at, tz)}</span>
                    </li>
                  ))}
                </ol>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </Page>
  );
}
