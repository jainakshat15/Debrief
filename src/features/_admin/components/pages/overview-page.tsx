import 'server-only';
import { recallEnabled } from '@/lib/recall';
import { Activity, AlertTriangle, Bot, GraduationCap, IndianRupee, Mic, Sparkles, Users } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Grid } from '@/components/ui/grid';
import { Link } from '@/components/ui/link';
import { Page } from '@/components/ui/page';
import { PageHeader } from '@/components/ui/page-header';
import { Stack } from '@/components/ui/stack';
import { Stat, StatGrid } from '@/components/ui/stat';
import { formatINR } from '@/lib/money';
import { USAGE_EVENTS } from '../../constants';
import { formatCount, formatHours, formatUsd } from '../../format';
import { resolveRange } from '../../range';
import { teacherBudgets } from '../../server/ai';
import { requireAdminPage } from '../../server/guard';
import { queueHealth, recentWebhooks } from '../../server/jobs';
import { revenueTotals } from '../../server/pricing';
import { overview } from '../../server/usage';
import { SimpleBars, TrendChart } from '../charts';

function delta(now: number, before: number) {
  if (before === 0 && now === 0) return undefined;
  if (before === 0)
    return { value: `+${formatCount(now)}`, direction: 'up' as const, label: 'vs previous 30 days' };
  const pct = Math.round(((now - before) / before) * 100);
  return {
    value: `${pct > 0 ? '+' : ''}${pct}%`,
    direction: pct > 0 ? ('up' as const) : pct < 0 ? ('down' as const) : ('flat' as const),
    label: 'vs previous 30 days',
  };
}

export async function OverviewPage() {
  await requireAdminPage('/admin');
  const now = new Date();
  const last30 = resolveRange({ range: '30d' }, now);
  const last7 = resolveRange({ range: '7d' }, now);
  const month = resolveRange({ range: 'month' }, now);
  const [data, revenue, queue, hooks, budgets] = await Promise.all([
    overview(last30, last7, month),
    revenueTotals(),
    queueHealth(),
    recentWebhooks({ limit: 1, offset: 0, failedOnly: true }),
    teacherBudgets(),
  ]);
  const overBudget = budgets.filter((b) => b.state === 'over');
  const nearBudget = budgets.filter((b) => b.state === 'warning');
  const alerts = [
    queue.byStatus.dead > 0 && {
      tone: 'danger' as const,
      title: `${formatCount(queue.byStatus.dead)} job${queue.byStatus.dead === 1 ? '' : 's'} gave up`,
      body: 'These jobs failed on every retry (for example a summary or an email). Check the error and retry them.',
      href: '/admin/jobs',
      cta: 'Open jobs',
    },
    queue.failures24h > 0 && {
      tone: 'warning' as const,
      title: `${formatCount(queue.failures24h)} job failure${queue.failures24h === 1 ? '' : 's'} in the last 24 hours`,
      body: 'Failed jobs retry on their own with a growing delay.',
      href: '/admin/jobs',
      cta: 'Open jobs',
    },
    queue.overdue > 0 && {
      tone: 'warning' as const,
      title: `${formatCount(queue.overdue)} job${queue.overdue === 1 ? ' is' : 's are'} waiting longer than a minute`,
      body: 'The worker or the cron route may not be running.',
      href: '/admin/jobs',
      cta: 'Open jobs',
    },
    recallEnabled() && hooks.failures7d > 0 && {
      tone: 'warning' as const,
      title: `${formatCount(hooks.failures7d)} recording webhook${hooks.failures7d === 1 ? '' : 's'} failed this week`,
      body: 'Recall.ai deliveries we couldn’t process. Recordings for those classes may be missing.',
      href: '/admin/jobs#webhooks',
      cta: 'See webhooks',
    },
    overBudget.length > 0 && {
      tone: 'danger' as const,
      title: `${formatCount(overBudget.length)} teacher${overBudget.length === 1 ? ' is' : 's are'} over their AI budget`,
      body: `${overBudget
        .slice(0, 3)
        .map((b) => b.name)
        .join(
          ', ',
        )}${overBudget.length > 3 ? ' and others' : ''}. Their AI features stop until next month unless you raise the cap.`,
      href: '/admin/ai#budgets',
      cta: 'Review budgets',
    },
    nearBudget.length > 0 && {
      tone: 'info' as const,
      title: `${formatCount(nearBudget.length)} teacher${nearBudget.length === 1 ? ' is' : 's are'} close to their AI budget`,
      body: 'They have used most of this month’s AI budget.',
      href: '/admin/ai#budgets',
      cta: 'Review budgets',
    },
  ].filter((a): a is Exclude<typeof a, false> => Boolean(a));

  return (
    <Page>
      <PageHeader
        eyebrow="Platform admin"
        title="Overview"
        description="How Debrief is being used across every workspace."
        actions={
          <Button asChild variant="secondary">
            <Link href="/admin/usage" variant="plain">
              Open usage dashboard
            </Link>
          </Button>
        }
      />

      <StatGrid className="sm:grid-cols-3">
        <Stat
          label="Active teachers"
          value={formatCount(data.activeTeachers7d)}
          unit={`7 d · ${formatCount(data.activeTeachers30d)} in 30 d`}
          delta={delta(data.activeTeachers30d, data.activeTeachersPrev30d)}
          info="Teachers who did anything that Debrief records as usage (scheduled, recorded, shared, graded…) in the last 7 days; the small number is the last 30 days."
          icon={<GraduationCap />}
          tone="accent"
          href="/admin/usage?range=7d"
        />
        <Stat
          label="Active students"
          value={formatCount(data.activeStudents7d)}
          unit={`7 d · ${formatCount(data.activeStudents30d)} in 30 d`}
          delta={delta(data.activeStudents30d, data.activeStudentsPrev30d)}
          info="Students with at least one recorded activity (attended, took a quiz, submitted work, asked a question…) in the last 7 days; the small number is the last 30 days."
          icon={<Users />}
          tone="info"
          href="/admin/usage?range=7d"
        />
        <Stat
          label="Classes recorded"
          value={formatCount(data.classesRecorded30d)}
          unit="30 d"
          info={`Recordings that finished in the last 30 days (event "${USAGE_EVENTS.classRecorded}").`}
          icon={<Mic />}
          tone="success"
        />
        <Stat
          label="Recording hours"
          value={formatHours(data.recordingMinutes30d)}
          unit="30 d"
          info="Total length of those recordings, in hours."
          icon={<Activity />}
          tone="success"
        />
        <Stat
          label="AI spend"
          value={formatUsd(data.aiSpendMonthMicroUsd)}
          unit="this month"
          hint={`${formatCount(data.aiCallsMonth)} calls · ${formatCount(data.aiErrorsMonth)} failed`}
          info="What OpenRouter charged for every AI call since the 1st of this month (India time), across all teachers and features."
          icon={<Sparkles />}
          tone="warning"
          href="/admin/ai"
        />
        <Stat
          label="Projected monthly revenue"
          value={formatINR(revenue.totalPaise)}
          unit="/ month"
          hint={`${formatCount(revenue.teachers)} teachers × base fee + features`}
          info="What active teachers would pay this month: the base fee plus the prices of the features they selected (features switched off at the platform are not counted), plus tax. No payments are collected yet."
          icon={<IndianRupee />}
          tone="accent"
          href="/admin/pricing"
        />
      </StatGrid>

      <Grid cols="main">
        <Stack gap="lg">
          <TrendChart
            title="Daily active people"
            info="Distinct teachers and students with at least one recorded activity on each day (India time)."
            days={data.dau.map((d) => d.day)}
            series={[
              { id: 'teachers', label: 'Teachers', values: data.dau.map((d) => d.teachers) },
              { id: 'students', label: 'Students', values: data.dau.map((d) => d.students) },
            ]}
          />
          <TrendChart
            title="AI spend per day"
            info="OpenRouter cost of all AI calls per day, last 30 days."
            days={data.aiCostByDay.map((d) => d.day)}
            series={[{ id: 'cost', label: 'AI spend', values: data.aiCostByDay.map((d) => d.costMicroUsd) }]}
            unit="usd"
            area
          />
        </Stack>
        <Stack gap="lg">
          <Card>
            <CardHeader
              title="Needs attention"
              info="Failed jobs, webhook problems and AI budgets. Each alert links to where you can fix it."
            />
            <CardBody>
              {alerts.length === 0 ? (
                <Alert tone="success" title="All clear">
                  No failed jobs, webhook problems or AI budget issues right now.
                </Alert>
              ) : (
                <Stack gap="sm">
                  {alerts.map((a) => (
                    <Alert
                      key={a.title}
                      tone={a.tone}
                      title={a.title}
                      icon={
                        a.tone === 'danger' ? (
                          <AlertTriangle />
                        ) : a.href.startsWith('/admin/ai') ? (
                          <Bot />
                        ) : undefined
                      }
                      action={
                        <Button asChild size="sm" variant="secondary">
                          <Link href={a.href} variant="plain">
                            {a.cta}
                          </Link>
                        </Button>
                      }
                    >
                      {a.body}
                    </Alert>
                  ))}
                </Stack>
              )}
            </CardBody>
          </Card>
          <SimpleBars
            title="Top features by usage"
            info="Usage events per feature in the last 30 days (teachers’ and students’ actions together)."
            data={data.topFeatures.map((f) => ({ label: f.name, value: f.events }))}
          />
        </Stack>
      </Grid>
    </Page>
  );
}
