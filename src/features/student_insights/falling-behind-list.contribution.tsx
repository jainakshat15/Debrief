import { CircleCheck } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, EmptyState, Link, List, ListItem } from '@/components/ui';
import { getTeacherContext } from '@/lib/context';
import { isEnabled } from '@/lib/features';
import type { DashboardWidgetProps } from '@/lib/features/types';
import { reasonsText, RiskBadge } from './components/risk-badge';
import { fallingBehind, getThresholds } from './server/service';

type Row = Awaited<ReturnType<typeof fallingBehind>>[number];

function Row({ row }: { row: Row }) {
  return (
    <ListItem
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{row.name}</span>
          <RiskBadge score={row.flag.riskScore} />
        </span>
      }
      description={reasonsText(row.flag.reasons)}
      trailing={
        <Button asChild size="sm">
          <Link href={`/teach/students/${row.flag.studentId}`} variant="plain">
            View student
          </Link>
        </Button>
      }
    />
  );
}

/** Dashboard panel "Students falling behind" (riskiest six, the rest folded away). */
export default async function FallingBehindList({ orgId, teacherId }: DashboardWidgetProps) {
  const ctx = await getTeacherContext();
  if (ctx.orgId !== orgId || ctx.userId !== teacherId || !isEnabled(ctx, 'student_insights')) return null;
  const [rows, t] = await Promise.all([fallingBehind(ctx), getThresholds(ctx)]);
  const top = rows.slice(0, 6);
  const rest = rows.slice(6);
  return (
    <Card id="dash-risk">
      <CardHeader
        title="Students falling behind"
        description={`Missed deadlines, scores under ${t.averagePct}% or attendance under ${t.attendancePct}%.`}
        actions={
          <Button asChild size="sm" variant="ghost">
            <Link href="/teach/students?risk=1" variant="plain">
              All students ›
            </Link>
          </Button>
        }
      />
      <CardBody>
        {rows.length === 0 ? (
          <EmptyState size="compact" icon={<CircleCheck />} title="No one is falling behind." />
        ) : (
          <>
            <List>
              {top.map((r) => (
                <Row key={r.flag.id} row={r} />
              ))}
            </List>
            {rest.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer rounded-xs py-2 text-small font-semibold text-accent-ink focus-visible:focus-ring">
                  {rest.length} more to watch
                </summary>
                <List>
                  {rest.map((r) => (
                    <Row key={r.flag.id} row={r} />
                  ))}
                </List>
              </details>
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
}
