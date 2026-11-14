import 'server-only';
import { BookOpen, Users } from 'lucide-react';
import Link from 'next/link';
import { Badge, Button, Card, DifficultyBadge, EmptyState, List, ListItem, Section } from '@/components/ui';
import { getTeacherContextFor } from '@/lib/context';
import type { ClassTabProps } from '@/lib/features/types';
import { LIBRARY_STATUS } from '../lib/content-types';
import { flagsOf, toClassDTO } from '../server/dto';
import { listLibrary, loadSyllabusTree, teacherClasses } from '../server/items';
import { ContentTypeBadge } from './content-type-badge';
import { CreateMenu } from './create-menu';
import { itemHref } from './types';

/** Class page "Content" tab (teacher): what was made for this class, with the Create menu pre-filled. */
export default async function ClassContentTab({ classId, orgId }: ClassTabProps) {
  const ctx = await getTeacherContextFor(orgId);
  if (!ctx.features.has('content_library')) return null;
  const flags = flagsOf(ctx);
  const [rows, syllabus, classes] = await Promise.all([
    listLibrary(ctx, { classId }),
    loadSyllabusTree(ctx),
    teacherClasses(ctx),
  ]);
  const cls = classes.find((c) => c.id === classId);
  const pre = rows.filter((r) => r.phase === 'pre');
  const post = rows.filter((r) => r.phase !== 'pre');
  const list = (items: typeof rows) => (
    <List variant="card">
      {items.map((r) => (
        <ListItem
          key={r.id}
          href={itemHref(r)}
          leading={<ContentTypeBadge type={r.type} />}
          title={r.title}
          description={r.topicNames.join(' · ') || undefined}
          meta={
            r.audience
              ? `${r.done}/${r.audience} done · ${r.batches.map((b) => b.name).join(', ')}`
              : 'Not shared yet'
          }
          trailing={
            <span className="flex flex-wrap items-center gap-1.5">
              {flags.difficultyOn && r.difficulty ? <DifficultyBadge level={r.difficulty} compact /> : null}
              <Badge tone={LIBRARY_STATUS[r.status].tone}>{LIBRARY_STATUS[r.status].label}</Badge>
            </span>
          }
        />
      ))}
    </List>
  );
  return (
    <Section
      title="Content"
      description="Quizzes, notes and practice made for this class. Share them with the class’s batches."
      actions={
        <span className="flex flex-wrap gap-2">
          <Button asChild variant="ghost" size="sm" iconLeft={<BookOpen aria-hidden />}>
            <Link href="/teach/library">Open library</Link>
          </Button>
          <CreateMenu
            context={{ classId, subjectId: cls?.subjectId ?? null, chapterId: cls?.chapterId ?? null }}
            flags={flags}
            syllabus={syllabus}
            classes={classes.map(toClassDTO)}
            size="sm"
          />
        </span>
      }
    >
      {rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Users aria-hidden />}
            title="Nothing for this class yet"
            description="Use Create to make a quiz, notes or flashcards from what was taught."
          />
        </Card>
      ) : (
        <div className="grid gap-4">
          {pre.length ? (
            <div className="grid gap-2">
              <span className="eyebrow">Before class</span>
              {list(pre)}
            </div>
          ) : null}
          {post.length ? (
            <div className="grid gap-2">
              {pre.length ? <span className="eyebrow">After class</span> : null}
              {list(post)}
            </div>
          ) : null}
        </div>
      )}
    </Section>
  );
}
