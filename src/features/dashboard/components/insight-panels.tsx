import 'server-only';
import { BarChart3, BookOpen, Bot, Clock, Users, Video } from 'lucide-react';
import { BarChart, Card, CardBody, CardHeader, EmptyState, Meter, Stat, StatGrid } from '@/components/ui';
import { aiHelpersOn } from '@/lib/features/catalog';
import type { TeacherContext } from '@/lib/context';
import { classByClass, teacherUsage, USAGE_DAYS } from '../server/insights';
import { ClassByClassCharts } from './class-by-class';

// ---------------------------------------------------------------- Class by class

export async function ClassByClassPanel({ ctx }: { ctx: TeacherContext }) {
  const trend = await classByClass(ctx);
  if (trend === null) return null;
  const all = trend.views[0];
  return (
    <Card id="dash-class-trend" data-panel="dashboard.class-by-class">
      <CardHeader
        title="Class by class"
        description={all && all.classes.length ? `Last ${all.classes.length} classes` : 'Your recorded classes'}
        info="Attendance, average score and questions asked for your latest recorded classes. Pick a batch to see only its students."
      />
      <CardBody>
        {all && all.classes.length >= 2 ? (
          <ClassByClassCharts trend={trend} timeZone={ctx.timeZone} />
        ) : (
          <EmptyState size="compact" icon={<BarChart3 aria-hidden />} title="Trends appear after two classes." />
        )}
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------- Usage · last 30 days

const MICRO_USD = 1_000_000;

export function formatUsd(microUsd: number): string {
  const usd = microUsd / MICRO_USD;
  const digits = usd !== 0 && Math.abs(usd) < 0.1 ? 4 : 2;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  }).format(usd);
}

const num = new Intl.NumberFormat('en-IN');
const weekLabel = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone }).format(new Date(iso));

export async function UsagePanel({ ctx }: { ctx: TeacherContext }) {
  const u = await teacherUsage(ctx);
  const aiOn = aiHelpersOn(ctx.features);
  const budget = u.ai.budget;
  const capped = budget && budget.state !== 'no_cap' && budget.capMicroUsd > 0;
  return (
    <Card id="dash-usage" data-panel="dashboard.usage">
      <CardHeader
        title={`Usage · last ${USAGE_DAYS} days`}
        description={aiOn ? 'Your recordings, AI spend and students in this workspace.' : 'Your recordings and students in this workspace.'}
      />
      <CardBody className="grid gap-5">
        <StatGrid aria-label="Usage in the last 30 days">
          {u.recording && (
            <Stat label="Classes recorded" icon={<Video aria-hidden />} value={num.format(u.recording.classes)} />
          )}
          {u.recording && (
            <Stat label="Minutes recorded" icon={<Clock aria-hidden />} value={num.format(u.recording.minutes)} />
          )}
          {aiOn && (
            <Stat
              label="AI spend"
              icon={<Bot aria-hidden />}
              info="What the AI work in this workspace cost over the last 30 days: summaries, practice material, quizzes and the assistant."
              value={formatUsd(u.ai.spentMicroUsd)}
              hint={`${num.format(u.ai.calls)} AI ${u.ai.calls === 1 ? 'task' : 'tasks'}`}
            />
          )}
          <Stat
            label="Active students"
            icon={<Users aria-hidden />}
            info="Students in your batches who signed in, opened something, took a quiz or handed in work in the last 30 days."
            value={num.format(u.activeStudents)}
          />
          {u.contentMade !== null && (
            <Stat
              label="Content made"
              icon={<BookOpen aria-hidden />}
              info="Notes, practice sets, flashcards, quizzes and files you added to your library in the last 30 days."
              value={num.format(u.contentMade)}
            />
          )}
        </StatGrid>
        <div className="grid gap-5 md:grid-cols-2">
          {u.recording && (
            <BarChart
              title="Minutes per week"
              description="Recorded class minutes"
              data={u.recording.weeks.map((w) => ({ label: weekLabel(w.start, ctx.timeZone), value: w.minutes }))}
              height={120}
            />
          )}
          {aiOn && (
            <div className="grid content-start gap-2" data-block="dashboard.ai-budget">
              <p className="text-small font-semibold text-ink">Monthly AI budget</p>
              {capped ? (
                <>
                  <Meter
                    label="AI budget used this month"
                    value={Math.min(budget.spentMicroUsd, budget.capMicroUsd)}
                    max={budget.capMicroUsd}
                    low={budget.capMicroUsd * 0.8}
                    high={budget.capMicroUsd * 0.95}
                    optimum="low"
                    valueText={`${formatUsd(budget.spentMicroUsd)} of ${formatUsd(budget.capMicroUsd)}`}
                  />
                  <p className="text-caption text-ink-3">
                    {budget.state === 'over'
                      ? 'You’ve used this month’s AI budget. AI features resume next month, or ask the platform admin to raise it.'
                      : budget.state === 'warning'
                        ? 'Close to this month’s AI budget. It resets on the 1st.'
                        : 'Across all your workspaces. It resets on the 1st.'}
                  </p>
                </>
              ) : (
                <p className="text-small text-ink-3">No monthly cap on your AI use.</p>
              )}
            </div>
          )}
        </div>
      </CardBody>
    </Card>
  );
}
