import 'server-only';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { recallEnabled } from '@/lib/recall';
import { getSyllabusPickerData } from '@/features/syllabus';
import { getStudentContext, getTeacherContext, type StudentContext, type TeacherContext } from '@/lib/context';
import { isAppError } from '@/lib/errors';
import { isEnabled } from '@/lib/features';
import type { ScheduleFormData } from '../components/schedule-class-dialog';
import { scheduleFormOptions } from './queries';

/** Teacher context for a page; signed-out visitors go to sign-in (and come back). */
export async function teacherPageContext(next: string): Promise<TeacherContext> {
  // Per-request page: never prerender (the session and env are only known at request time).
  await connection();
  try {
    return await getTeacherContext();
  } catch (error) {
    if (isAppError(error) && error.code === 'UNAUTHENTICATED') redirect(`/sign-in?next=${encodeURIComponent(next)}`);
    throw error;
  }
}

export async function studentPageContext(next: string): Promise<StudentContext> {
  await connection();
  try {
    return await getStudentContext();
  } catch (error) {
    if (isAppError(error) && error.code === 'UNAUTHENTICATED') redirect(`/sign-in?next=${encodeURIComponent(next)}`);
    throw error;
  }
}

/** Everything the "Schedule a class" dialog needs (syllabus pickers only when `syllabus` is on). */
export async function loadScheduleFormData(ctx: TeacherContext): Promise<ScheduleFormData> {
  const [options, syllabus] = await Promise.all([
    scheduleFormOptions(ctx),
    isEnabled(ctx, 'syllabus') ? getSyllabusPickerData(ctx) : Promise.resolve(null),
  ]);
  return {
    batches: options.batches,
    students: options.students,
    syllabus,
    timeZone: ctx.timeZone,
    botOn: recallEnabled() && isEnabled(ctx, 'recording'),
  };
}
