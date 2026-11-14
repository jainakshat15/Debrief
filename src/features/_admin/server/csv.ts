import 'server-only';
import { FEATURE_KEYS } from '@/lib/features/keys';
import { MICRO_USD } from '../constants';
import { toCsv } from '../format';
import type { ResolvedRange } from '../range';
import type { UsageFilter } from '../schemas';
import { aiCostByTeacherFeature, teacherStudents, teacherUsage } from './usage';

/** CSV exports of the usage dashboard. Rows are fetched page by page (bounded). */

const BATCH = 500;
const MAX_ROWS = 20_000;

const usd = (micro: number) => (micro / MICRO_USD).toFixed(4);

export async function teachersCsv(range: ResolvedRange, f: UsageFilter): Promise<string> {
  const header = [
    'teacher_id',
    'name',
    'email',
    'students',
    'active_students',
    'classes',
    'classes_recorded',
    'recording_minutes',
    'ai_tokens',
    'ai_cost_usd',
    ...FEATURE_KEYS.map((k) => `ai_cost_usd_${k}`),
    'features_selected',
    'monthly_price_inr',
    'last_active_utc',
    'range_from',
    'range_to',
  ];
  const lines: unknown[][] = [];
  for (let offset = 0; offset < MAX_ROWS; offset += BATCH) {
    const page = await teacherUsage(range, { ...f, limit: BATCH, offset });
    const byFeature = await aiCostByTeacherFeature(
      range,
      page.rows.map((r) => r.userId),
      f.org ?? null,
    );
    for (const r of page.rows) {
      const fc = byFeature.get(r.userId);
      lines.push([
        r.userId,
        r.name,
        r.email,
        r.students,
        r.activeStudents,
        r.classes,
        r.classesRecorded,
        r.recordingMinutes,
        r.aiTokens,
        usd(r.aiCostMicroUsd),
        ...FEATURE_KEYS.map((k) => usd(fc?.get(k) ?? 0)),
        r.featuresSelected,
        (r.monthlyPricePaise / 100).toFixed(2),
        r.lastActiveAt ? r.lastActiveAt.toISOString() : '',
        range.fromKey,
        range.toKey,
      ]);
    }
    if (page.rows.length < BATCH) break;
  }
  return toCsv(header, lines);
}

export async function studentsCsv(teacherId: string, range: ResolvedRange, f: UsageFilter): Promise<string> {
  const header = [
    'student_id',
    'user_id',
    'name',
    'email',
    'batches',
    'sign_ins',
    'classes_attended',
    'minutes_in_class',
    'quizzes',
    'submissions',
    'questions',
    'events',
    'last_active_utc',
    'range_from',
    'range_to',
  ];
  const lines: unknown[][] = [];
  for (let offset = 0; offset < MAX_ROWS; offset += BATCH) {
    const page = await teacherStudents(teacherId, range, { orgId: f.org, limit: BATCH, offset });
    for (const s of page.rows) {
      lines.push([
        s.studentId,
        s.userId ?? '',
        s.name,
        s.email,
        s.batches.join('; '),
        s.signIns,
        s.classesAttended,
        s.minutesInClass,
        s.quizzes,
        s.submissions,
        s.questions,
        s.events,
        s.lastActiveAt ? s.lastActiveAt.toISOString() : '',
        range.fromKey,
        range.toKey,
      ]);
    }
    if (page.rows.length < BATCH) break;
  }
  return toCsv(header, lines);
}
