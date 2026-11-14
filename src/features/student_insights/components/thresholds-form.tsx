'use client';

import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button, Card, CardBody, CardFooter, CardHeader, Field, Grid, NumberInput } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { recomputeFlagsAction, saveThresholdsAction } from '../actions';
import { THRESHOLD_LIMITS, type RiskThresholds } from '../risk';

const FIELDS: { key: keyof RiskThresholds; label: string; unit: string; info: string }[] = [
  {
    key: 'attendancePct',
    label: 'Attendance below',
    unit: '%',
    info: 'Counts against a student once they’ve had at least 2 recorded classes. Excused absences are left out.',
  },
  {
    key: 'averagePct',
    label: 'Average score below',
    unit: '%',
    info: 'Average of marks on graded assignments and quizzes. Far below (15 points under) counts double.',
  },
  {
    key: 'scoreDropPts',
    label: 'Scores falling by',
    unit: 'points',
    info: 'Compares the latest two marks with the three before them.',
  },
  {
    key: 'inactiveDays',
    label: 'No activity for',
    unit: 'days',
    info: 'No submissions, quiz attempts or classes attended in this many days.',
  },
  {
    key: 'flagAt',
    label: 'Flag a student at',
    unit: 'points',
    info: 'Each missed deadline adds 2 points; low average 2 (4 when far below); low attendance, falling scores and inactivity 2 each.',
  },
];

/** Settings → "Students falling behind": the thresholds behind the flags. */
export function ThresholdsForm({ initial }: { initial: RiskThresholds }) {
  const [values, setValues] = useState<Record<keyof RiskThresholds, number | null>>(initial);
  const save = useAction(saveThresholdsAction, {
    onSuccess: (r) =>
      toast.success(`Thresholds saved · ${r.opened} newly flagged · ${r.resolved} back on track`),
  });
  const recompute = useAction(recomputeFlagsAction, {
    onSuccess: (r) =>
      toast.success(
        r.opened || r.resolved
          ? `Checked ${r.students} students · ${r.opened} newly flagged · ${r.resolved} back on track`
          : `Checked ${r.students} students · nothing changed`,
      ),
  });

  function submit() {
    const missing = FIELDS.find((f) => values[f.key] === null);
    if (missing) {
      toast.error(`Enter a value for “${missing.label}”`);
      return;
    }
    void save.execute({
      attendancePct: values.attendancePct ?? initial.attendancePct,
      averagePct: values.averagePct ?? initial.averagePct,
      scoreDropPts: values.scoreDropPts ?? initial.scoreDropPts,
      inactiveDays: values.inactiveDays ?? initial.inactiveDays,
      flagAt: values.flagAt ?? initial.flagAt,
    });
  }

  return (
    <Card>
      <CardHeader
        title="Students falling behind"
        description="When Debrief flags a student on your dashboard and Students page. Flags are checked every night and after grading."
      />
      <CardBody>
        <Grid cols="auto" minItemWidth="220px" gap="md">
          {FIELDS.map((f) => (
            <Field key={f.key} label={f.label} info={f.info} error={save.fieldErrors?.[f.key]?.[0]}>
              <NumberInput
                value={values[f.key]}
                onValueChange={(v) => setValues((cur) => ({ ...cur, [f.key]: v }))}
                min={THRESHOLD_LIMITS[f.key].min}
                max={THRESHOLD_LIMITS[f.key].max}
                unit={f.unit}
              />
            </Field>
          ))}
        </Grid>
      </CardBody>
      <CardFooter>
        <Button
          variant="ghost"
          iconLeft={<RefreshCw />}
          loading={recompute.isPending}
          onClick={() => void recompute.execute(undefined)}
        >
          Check again now
        </Button>
        <Button variant="primary" loading={save.isPending} onClick={submit}>
          Save thresholds
        </Button>
      </CardFooter>
    </Card>
  );
}
