import 'server-only';
import { scheduleFormOptions } from '@/features/scheduling';
import { getSyllabusPickerData } from '@/features/syllabus';
import { getTeacherContext } from '@/lib/context';
import { toDateKey } from '@/lib/dates';
import { getEnv } from '@/lib/env';
import { isEnabled } from '@/lib/features';
import type { ClassesHeaderActionProps } from '@/lib/features/types';
import { recallEnabled } from '@/lib/recall';
import { getTranscriber } from './server/transcriber';
import { NewRecordedClassButtons } from './components/new-recorded-class';

/**
 * Classes page header (`classesHeaderActions`): "Record by link" and "Upload a recording". Only rendered when
 * `recording` is effective; the syllabus pickers only when `syllabus` is on.
 */
export default async function NewRecordedClassActions({ orgId }: ClassesHeaderActionProps) {
  const ctx = await getTeacherContext();
  if (ctx.orgId !== orgId || !isEnabled(ctx, 'recording')) return null;
  const [options, syllabus] = await Promise.all([
    scheduleFormOptions(ctx),
    isEnabled(ctx, 'syllabus') ? getSyllabusPickerData(ctx) : Promise.resolve(null),
  ]);
  return (
    <NewRecordedClassButtons
      data={{
        orgId,
        timeZone: ctx.timeZone,
        today: toDateKey(new Date(), ctx.timeZone),
        maxBytes: getEnv().storage.maxUploadBytes,
        batches: options.batches.map((b) => ({ id: b.id, name: b.name, studentIds: b.studentIds })),
        students: options.students,
        syllabus,
        botOn: recallEnabled(),
        transcribes: getTranscriber() !== null,
      }}
    />
  );
}
