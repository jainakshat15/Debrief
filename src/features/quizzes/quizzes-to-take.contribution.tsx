import 'server-only';
import { Timer } from 'lucide-react';
import NextLink from 'next/link';
import { Badge, Button, Card, CardHeader, List, ListItem } from '@/components/ui';
import { getStudentContext } from '@/lib/context';
import { isAppError } from '@/lib/errors';
import type { StudentHomeWidgetProps } from '@/lib/features/types';
import { logger } from '@/lib/logger';
import { listStudentQuizzes, type StudentQuizRow } from './server/attempts';

/** Student home: "Quizzes to take" — in-progress first, then open ones. Renders nothing when empty or off. */
export default async function QuizzesToTake(_props: StudentHomeWidgetProps) {
  let rows: StudentQuizRow[];
  try {
    const ctx = await getStudentContext();
    if (!ctx.features.has('quizzes')) return null;
    rows = (await listStudentQuizzes(ctx))
      .filter((r) => r.state === 'in_progress' || r.state === 'todo')
      .slice(0, 5);
  } catch (error) {
    if (!isAppError(error)) logger.warn({ err: error }, 'quizzes: quizzes-to-take widget failed');
    return null;
  }
  if (rows.length === 0) return null;
  return (
    <Card>
      <CardHeader
        title="Quizzes to take"
        actions={
          <Button asChild size="sm" variant="ghost">
            <NextLink href="/learn/quizzes">See all</NextLink>
          </Button>
        }
      />
      <List>
        {rows.map((r) => (
          <ListItem
            key={r.itemId}
            href={
              r.inProgressAttemptId
                ? `/learn/quizzes/${r.itemId}/take/${r.inProgressAttemptId}`
                : `/learn/quizzes/${r.itemId}`
            }
            title={r.title}
            description={`${r.questionCount} questions · ${r.timeLabel}`}
            leading={<Timer aria-hidden className="size-5 text-ink-3" />}
            trailing={r.state === 'in_progress' ? <Badge tone="warning">In progress</Badge> : null}
          />
        ))}
      </List>
    </Card>
  );
}
