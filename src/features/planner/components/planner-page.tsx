import 'server-only';
import NextLink from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { connection } from 'next/server';
import { Button, FeatureOffState, Page } from '@/components/ui';
import { getSyllabusPickerData } from '@/features/syllabus';
import { scheduleFormOptions } from '@/features/scheduling';
import { getTeacherContext, type TeacherContext } from '@/lib/context';
import { toDateKey } from '@/lib/dates';
import { isAppError } from '@/lib/errors';
import { isEnabled } from '@/lib/features';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import { planMaterialOptions } from '../server/material';
import { checkPlanRows, getPlan, listHolidays, listPlans } from '../server/service';
import { PlannerEditor } from './planner-editor';

async function context(): Promise<TeacherContext> {
  // Per-request page: never prerender (the session and env are only known at request time).
  await connection();
  try {
    return await getTeacherContext();
  } catch (error) {
    if (isAppError(error) && error.code === 'UNAUTHENTICATED') redirect('/sign-in?next=%2Fteach%2Fplanner');
    throw error;
  }
}

/** /teach/planner (?plan=<id>) */
export async function PlannerPage({
  planId,
  isNew = false,
}: {
  planId: string | undefined;
  isNew?: boolean;
}) {
  const ctx = await context();
  if (!isEnabled(ctx, 'planner'))
    return (
      <Page>
        <FeatureOffState
          titleAs="h1"
          feature={FEATURE_CATALOG.planner.name}
          action={
            <Button asChild variant="primary">
              <NextLink href="/teach/settings?section=features">Open feature settings</NextLink>
            </Button>
          }
        />
      </Page>
    );
  const [plans, options, syllabus, holidays, materials] = await Promise.all([
    listPlans(ctx),
    scheduleFormOptions(ctx),
    getSyllabusPickerData(ctx),
    listHolidays(ctx),
    planMaterialOptions(ctx),
  ]);
  const chosen = planId ?? (isNew ? undefined : plans[0]?.id);
  let plan = null;
  if (chosen) {
    try {
      plan = await getPlan(ctx, chosen);
    } catch (error) {
      if (isAppError(error) && error.code === 'NOT_FOUND') notFound();
      throw error;
    }
  }
  const checks = plan ? await checkPlanRows(ctx, plan.rows) : [];
  return (
    <Page width="wide">
      <PlannerEditor
        data={{
          plans,
          plan: plan
            ? {
                id: plan.id,
                name: plan.name,
                meetingPlatform: plan.meetingPlatform,
                meetingUrl: plan.meetingUrl,
                rows: plan.rows,
                materials: plan.materials,
              }
            : null,
          materials,
          orgId: ctx.orgId,
          checks,
          batches: options.batches.map((b) => ({ id: b.id, name: b.name, studentIds: b.studentIds })),
          students: options.students.map((s) => ({ id: s.id, name: s.name })),
          subjects: syllabus.subjects,
          batchSubjects: syllabus.batchSubjects,
          holidays,
          timeZone: ctx.timeZone,
          today: toDateKey(new Date(), ctx.timeZone),
        }}
      />
    </Page>
  );
}
