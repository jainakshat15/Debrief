import 'server-only';
import NextLink from 'next/link';
import { Button, Card, CardHeader, List, ListItem } from '@/components/ui';
import { getStudentContext } from '@/lib/context';
import { isAppError } from '@/lib/errors';
import type { StudentHomeWidgetProps } from '@/lib/features/types';
import { logger } from '@/lib/logger';
import { ContentTypeBadge } from './components/content-type-badge';
import { listStudentContent, type StudentContentRow } from './server/student';

/** Student home: "New for you" — the latest shared items not finished yet. Renders nothing when empty or off. */
export default async function NewForYou(_props: StudentHomeWidgetProps) {
  let rows: StudentContentRow[];
  try {
    const ctx = await getStudentContext();
    if (!ctx.features.has('content_library')) return null;
    rows = (await listStudentContent(ctx)).filter((r) => r.progress !== 'done').slice(0, 5);
  } catch (error) {
    if (!isAppError(error)) logger.warn({ err: error }, 'content_library: new-for-you widget failed');
    return null;
  }
  if (rows.length === 0) return null;
  return (
    <Card>
      <CardHeader
        title="New for you"
        description="Shared by your teachers and not finished yet."
        actions={
          <Button asChild size="sm" variant="ghost">
            <NextLink href="/learn/content">See all</NextLink>
          </Button>
        }
      />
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
    </Card>
  );
}
