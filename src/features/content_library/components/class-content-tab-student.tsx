import 'server-only';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { BookOpen, Play } from 'lucide-react';
import NextLink from 'next/link';
import type { ReactNode } from 'react';
import { Button, Card, DifficultyBadge, EmptyState, Section } from '@/components/ui';
import { contentProgress, files, quizAttempts } from '@/db/schema';
import { getStudentContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import type { ClassTabProps } from '@/lib/features/types';
import { levelOf } from '@/features/difficulty';
import { loadStudentItems } from '../server/student';
import { ClassContentSplit, type SplitItem } from './class-content-split';
import { ContentBodyView } from './content-body-view';
import { FlashcardStudy } from './flashcard-study';

/**
 * Class page "Content" tab (student): what the teacher shared for this class, as the prototype's split pane (list on
 * the left, the selected item on the right). Standalone pages (`/learn/content/[id]`, `/learn/quizzes/[id]`) stay.
 */
export default async function ClassContentTabStudent({ classId, orgId }: ClassTabProps) {
  const ctx = await getStudentContext();
  const items = (await loadStudentItems(ctx)).filter(
    (s) => s.item.orgId === orgId && (s.share.classId === classId || s.item.classId === classId),
  );
  if (items.length === 0) {
    return (
      <Section title="Content" description="What your teacher shared for this class.">
        <Card>
          <EmptyState
            icon={<BookOpen aria-hidden />}
            title="Nothing shared for this class yet"
            description="Notes, flashcards and quizzes your teacher shares show up here."
          />
        </Card>
      </Section>
    );
  }

  const db = getDb();
  const ids = items.map((s) => s.item.id);
  const studentIds = [...new Set(items.map((s) => s.studentId))];
  const fileIds = items.map((s) => s.item.fileId).filter((f): f is string => !!f);
  const [progress, attempts, fileRows] = await Promise.all([
    db
      .select({ itemId: contentProgress.contentItemId })
      .from(contentProgress)
      .where(and(eq(contentProgress.orgId, orgId), inArray(contentProgress.contentItemId, ids), inArray(contentProgress.studentId, studentIds), eq(contentProgress.status, 'done'))),
    db
      .select({ itemId: quizAttempts.contentItemId })
      .from(quizAttempts)
      .where(and(inArray(quizAttempts.contentItemId, ids), inArray(quizAttempts.studentId, studentIds), isNotNull(quizAttempts.submittedAt))),
    fileIds.length
      ? db.select({ id: files.id, filename: files.filename }).from(files).where(and(eq(files.orgId, orgId), inArray(files.id, fileIds)))
      : Promise.resolve([]),
  ]);
  const done = new Set([...progress, ...attempts].map((p) => p.itemId));

  const split: SplitItem[] = [];
  const bodies: Record<string, ReactNode> = {};
  for (const s of items) {
    const level = s.features.has('difficulty') ? levelOf(s.item.difficulty) : null;
    const quiz = s.item.type === 'quiz';
    split.push({
      id: s.item.id,
      type: s.item.type,
      title: s.item.title,
      dueAt: s.share.dueAt?.toISOString() ?? null,
      done: done.has(s.item.id),
      message: s.share.message,
      teacherName: s.teacherName,
      href: quiz ? `/learn/quizzes/${s.item.id}` : `/learn/content/${s.item.id}`,
      level: level ? <DifficultyBadge level={level} compact /> : null,
    });
    bodies[s.item.id] = quiz ? (
      <div className="grid gap-3">
        {s.item.description ? <p className="text-small text-ink-2">{s.item.description}</p> : null}
        <div>
          <Button asChild variant="primary" iconLeft={<Play aria-hidden />}>
            <NextLink href={`/learn/quizzes/${s.item.id}`}>{done.has(s.item.id) ? 'See your result' : 'Start quiz'}</NextLink>
          </Button>
        </div>
      </div>
    ) : s.item.body?.type === 'flashcards' ? (
      <FlashcardStudy cards={s.item.body.cards.map((c) => ({ front: c.front, back: c.back }))} title={s.item.title} />
    ) : (
      <ContentBodyView
        body={s.item.body}
        fileId={s.item.fileId}
        fileName={fileRows.find((f) => f.id === s.item.fileId)?.filename ?? null}
        mode="student"
      />
    );
  }

  return (
    <Section title="Content" description="What your teacher shared for this class. Pick an item to open it here.">
      <ClassContentSplit items={split} bodies={bodies} timeZone={ctx.timeZone} />
    </Section>
  );
}
