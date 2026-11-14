import 'server-only';
import NextLink from 'next/link';
import { Library } from 'lucide-react';
import { Button, Card, CardHeader, EmptyState, List, ListItem } from '@/components/ui';
import { portalOwners } from '@/features/student_portal';
import { getStudentContext } from '@/lib/context';
import type { StudentHomeWidgetProps } from '@/lib/features/types';
import { ContentTypeBadge } from './components/content-type-badge';
import { listStudentContent } from './server/student';

/**
 * Student home: "New for you" — the latest shared study material (notes, flashcards, practice, files…) not finished
 * yet. Quizzes are not listed here: they are in "Due next". Only items of teachers with `content_library` and the
 * student portal on; hidden when no teacher has both.
 */
export default async function NewForYou(_props: StudentHomeWidgetProps) {
  const ctx = await getStudentContext();
  const owners = await portalOwners(ctx, 'content_library');
  if (owners.length === 0) return null;
  const ok = new Set(owners.map((o) => `${o.teacherId}|${o.orgId}`));
  const rows = (await listStudentContent(ctx))
    .filter((r) => ok.has(`${r.teacherId}|${r.orgId}`) && r.progress !== 'done')
    .slice(0, 5);
  return (
    <Card data-widget="content_library.new-for-you">
      <CardHeader
        title="New for you"
        info="Notes, flashcards, practice and files your teachers shared that you haven't finished yet. Newest first."
        actions={
          <Button asChild size="sm" variant="ghost">
            <NextLink href="/learn/content">See all</NextLink>
          </Button>
        }
      />
      {rows.length === 0 ? (
        <EmptyState
          size="compact"
          icon={<Library aria-hidden />}
          title="Nothing new to study"
          description="When your teachers share notes, flashcards or practice, they show up here."
        />
      ) : (
        <List>
          {rows.map((r) => (
            <ListItem
              key={r.id}
              href={`/learn/content/${r.id}`}
              title={r.title}
              description={`From ${r.teacherName}`}
              leading={<ContentTypeBadge type={r.type} />}
            />
          ))}
        </List>
      )}
    </Card>
  );
}
