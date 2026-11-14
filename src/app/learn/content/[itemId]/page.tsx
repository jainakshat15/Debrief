import { Clock, MessageSquareQuote, Tag, Video } from 'lucide-react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { Badge, Card, DifficultyBadge, Page, PageHeader, SkeletonPage } from '@/components/ui';
import { formatDateTime } from '@/lib/dates';
import { ContentBodyView } from '@/features/content_library/components/content-body-view';
import { ContentTypeBadge } from '@/features/content_library/components/content-type-badge';
import { FlashcardStudy } from '@/features/content_library/components/flashcard-study';
import { CONTENT_TYPE_META } from '@/features/content_library/lib/content-types';
import { loadOr, studentPage } from '@/features/content_library/page-guards';
import { getStudentItem } from '@/features/content_library/server/student';
import { levelOf } from '@/features/difficulty/lib';
import { MarkDone } from '../_components/mark-done';

export const metadata: Metadata = { title: 'Content' };

function isPast(d: Date): boolean {
  return d.getTime() < Date.now();
}

export default function StudentItemPage({ params }: PageProps<'/learn/content/[itemId]'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <StudentItem params={params} />
    </Suspense>
  );
}

async function StudentItem({ params }: { params: Promise<{ itemId: string }> }) {
  const { itemId } = await params;
  const guard = await studentPage(`/learn/content/${itemId}`, ['content_library']);
  if (!guard.ok) return guard.node;
  const loaded = await loadOr(() => getStudentItem(guard.ctx, itemId), 'student');
  if (!loaded.ok) return loaded.node;
  const { item, share, features, progress, topicNames, classTitle, fileName, teacherName } = loaded.data;
  if (item.type === 'quiz') redirect(`/learn/quizzes/${item.id}`);
  const level =
    features.has('difficulty') && CONTENT_TYPE_META[item.type].itemDifficulty
      ? levelOf(item.difficulty)
      : null;
  const overdue = !!share.dueAt && isPast(share.dueAt) && progress !== 'done';
  const tz = guard.ctx.timeZone;

  return (
    <Page width="narrow">
      <PageHeader
        backHref="/learn/content"
        backLabel="All content"
        title={item.title}
        description={item.description ?? undefined}
        meta={
          <span className="flex flex-wrap items-center gap-2">
            <ContentTypeBadge type={item.type} />
            {level ? <DifficultyBadge level={level} /> : null}
            {share.dueAt ? (
              <Badge tone={overdue ? 'danger' : 'neutral'} icon={<Clock aria-hidden className="size-3.5" />}>
                {overdue ? 'Overdue · ' : 'Due '}
                {formatDateTime(share.dueAt, { timeZone: tz })}
              </Badge>
            ) : null}
          </span>
        }
      />
      {share.message ? (
        <Card variant="soft" padding="sm" className="flex gap-3">
          <MessageSquareQuote aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-3" />
          <p className="text-small text-ink-2">
            <span className="font-semibold text-ink">{teacherName}:</span> “{share.message}”
          </p>
        </Card>
      ) : null}
      {classTitle || topicNames.length ? (
        <div className="flex flex-wrap items-center gap-2 text-small text-ink-2">
          {classTitle ? (
            <Badge tone="neutral" icon={<Video aria-hidden className="size-3.5" />}>
              {classTitle}
            </Badge>
          ) : null}
          {topicNames.map((t) => (
            <Badge key={t} tone="neutral" icon={<Tag aria-hidden className="size-3.5" />}>
              {t}
            </Badge>
          ))}
        </div>
      ) : null}
      <Card>
        {item.body?.type === 'flashcards' ? (
          <FlashcardStudy
            cards={item.body.cards.map((c) => ({ front: c.front, back: c.back }))}
            title={item.title}
          />
        ) : (
          <ContentBodyView body={item.body} fileId={item.fileId} fileName={fileName} mode="student" />
        )}
      </Card>
      <MarkDone
        itemId={item.id}
        done={progress === 'done'}
        label={item.body?.type === 'link' || item.type === 'file' ? 'Mark as done' : 'Mark as complete'}
      />
    </Page>
  );
}
