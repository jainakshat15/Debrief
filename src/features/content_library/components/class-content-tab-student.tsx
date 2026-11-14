import 'server-only';
import { BookOpen } from 'lucide-react';
import { Card, DifficultyBadge, EmptyState, List, ListItem, Section } from '@/components/ui';
import { getStudentContext } from '@/lib/context';
import type { ClassTabProps } from '@/lib/features/types';
import { levelOf } from '@/features/difficulty';
import { loadStudentItems } from '../server/student';
import { ContentTypeBadge } from './content-type-badge';
import { formatShortDate } from './types';

/** Class page "Content" tab (student): what the teacher shared with them for this class. */
export default async function ClassContentTabStudent({ classId, orgId }: ClassTabProps) {
  const ctx = await getStudentContext();
  const items = (await loadStudentItems(ctx)).filter(
    (s) => s.item.orgId === orgId && (s.share.classId === classId || s.item.classId === classId),
  );
  return (
    <Section title="Content" description="What your teacher shared for this class.">
      {items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<BookOpen aria-hidden />}
            title="Nothing shared for this class yet"
            description="Notes, flashcards and quizzes your teacher shares show up here."
          />
        </Card>
      ) : (
        <List variant="card">
          {items.map((s) => {
            const level = s.features.has('difficulty') ? levelOf(s.item.difficulty) : null;
            return (
              <ListItem
                key={s.item.id}
                href={s.item.type === 'quiz' ? `/learn/quizzes/${s.item.id}` : `/learn/content/${s.item.id}`}
                leading={<ContentTypeBadge type={s.item.type} />}
                title={s.item.title}
                description={s.share.message ?? undefined}
                meta={
                  s.share.dueAt
                    ? `Due ${formatShortDate(s.share.dueAt.toISOString(), ctx.timeZone)}`
                    : `From ${s.teacherName}`
                }
                trailing={level ? <DifficultyBadge level={level} compact /> : undefined}
              />
            );
          })}
        </List>
      )}
    </Section>
  );
}
