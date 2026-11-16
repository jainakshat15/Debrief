import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { classInvites, classes, notifications } from '@/db/schema';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { classReminderJob } from './jobs';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});

async function remind(features: FeatureKey[], kind: '24h' | '15m') {
  const teacher = await makeTeacher({ features });
  const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
  const startsAt = new Date(Date.now() + 86_400_000);
  const [cls] = await getDb()
    .insert(classes)
    .values({ orgId: teacher.orgId, teacherId: teacher.userId, title: 'Graphs', startsAt, durationMin: 60, timeZone: 'Asia/Kolkata' })
    .returning();
  await getDb().insert(classInvites).values({ classId: cls!.id, studentId: s.studentId, orgId: teacher.orgId });
  const ctx = { jobId: 'job_x', name: classReminderJob.name, attempt: 1, maxAttempts: 3, orgId: teacher.orgId, teacherId: teacher.userId, log: console as never, signal: new AbortController().signal };
  const result = (await classReminderJob.handler(
    { classId: cls!.id, orgId: teacher.orgId, kind, startsAt: startsAt.toISOString() },
    ctx,
  )) as { students: number };
  const inApp = await getDb()
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, s.userId), eq(notifications.type, `scheduling.reminder_${kind}`)));
  return { result, inApp };
}

describe('class reminders reach students through deliverToStudents (review #4)', () => {
  it('in-app when the teacher has the portal on', async () => {
    const { inApp } = await remind(['scheduling', 'notifications', 'student_portal'], '24h');
    expect(inApp).toHaveLength(1);
  });

  it('by email (day before only) when the portal is off, never in-app', async () => {
    const day = await remind(['scheduling', 'notifications'], '24h');
    expect(day.inApp).toHaveLength(0);
    expect(day.result.students).toBe(1);
    const soon = await remind(['scheduling', 'notifications'], '15m');
    expect(soon.inApp).toHaveLength(0);
    expect(soon.result.students).toBe(0);
  });
});
