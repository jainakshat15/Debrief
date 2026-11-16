'use client';

import { useState } from 'react';
import { BarChart, Select, type ChartColor } from '@/components/ui';
import type { ClassTrend } from '../server/insights';

/** Unique, short bar labels ("12 Nov", "12 Nov (2)") so two classes on one day stay apart. */
function labels(classes: { startsAt: string }[], timeZone: string): string[] {
  const fmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone });
  const seen = new Map<string, number>();
  return classes.map((c) => {
    const base = fmt.format(new Date(c.startsAt));
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n > 1 ? `${base} (${n})` : base;
  });
}

const tone = (value: number, warnBelow: number | null): ChartColor =>
  warnBelow !== null && value < warnBelow ? 'warning' : 'data-1';

/**
 * "Class by class" (prototype `t-dashboard`): attendance, average score and questions asked for the last classes,
 * for all batches or one batch. Each chart has a "Show as table" toggle (ChartFrame). Amber bars are below 75%
 * attendance or a 60% average.
 */
export function ClassByClassCharts({ trend, timeZone }: { trend: ClassTrend; timeZone: string }) {
  const [key, setKey] = useState(trend.views[0]?.key ?? 'all');
  const view = trend.views.find((v) => v.key === key) ?? trend.views[0];
  if (!view) return null;
  const names = labels(view.classes, timeZone);
  const rows = view.classes.map((c, i) => ({ ...c, label: names[i] ?? '' }));
  const att = rows.filter((r) => r.attendance !== null);
  const score = rows.filter((r) => r.score !== null);
  const qs = rows.filter((r) => r.questions !== null);
  const last = att.at(-1)?.attendance ?? null;
  const prev = att.at(-2)?.attendance ?? null;
  const delta = last !== null && prev !== null ? last - prev : null;
  const fewClasses = view.classes.length < 2;
  return (
    <div className="grid gap-5">
      {trend.views.length > 1 && (
        <Select
          aria-label="Batch"
          value={view.key}
          onValueChange={setKey}
          options={trend.views.map((v) => ({ value: v.key, label: v.label }))}
          className="w-full sm:w-64"
        />
      )}
      {fewClasses ? (
        <p className="text-small text-ink-3">Trends appear after two classes.</p>
      ) : (
        <>
          {trend.series.attendance && (
            <BarChart
              title="Attendance"
              description={
                delta === null
                  ? 'Share of students who came, on time or late'
                  : delta === 0
                    ? 'Same as last class'
                    : `${delta > 0 ? '+' : ''}${delta} pts vs last class`
              }
              info="Share of students who came to each class, on time or late. Excused absences are left out."
              data={att.map((r) => ({ label: r.label, value: r.attendance ?? 0, color: tone(r.attendance ?? 0, 75) }))}
              valueFormat={(v) => `${Math.round(v)}%`}
              height={140}
            />
          )}
          {trend.series.score && (
            <BarChart
              title="Average score"
              description="On quizzes and graded work from each class"
              info="Average mark on quizzes and graded work set from each class, as a percentage. Work not yet graded is left out."
              data={score.map((r) => ({ label: r.label, value: r.score ?? 0, color: tone(r.score ?? 0, 60) }))}
              valueFormat={(v) => `${Math.round(v)}%`}
              height={140}
            />
          )}
          {trend.series.questions && (
            <BarChart
              title="Questions asked"
              description="On the recording, by students"
              info="Questions students asked about a moment in each class's recording."
              data={qs.map((r) => ({ label: r.label, value: r.questions ?? 0, color: 'data-2' }))}
              valueFormat={(v) => String(Math.round(v))}
              height={120}
            />
          )}
          {(trend.series.attendance || trend.series.score) && (
            <p className="text-small text-ink-3">Amber bars are below 75% attendance or a 60% average.</p>
          )}
        </>
      )}
    </div>
  );
}
