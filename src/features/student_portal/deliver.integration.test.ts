import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jobs } from '@/db/schema';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { deliverToStudents } from './server/deliver';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});

describe('email-only delivery (review #17)', () => {
  it('gives each message its own idempotency key even when they share a dedupe key', async () => {
    // Portal off → email-only.
    const teacher = await makeTeacher({ features: ['messaging', 'notifications'] });
    const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId });
    const send = (emailKey: string) =>
      deliverToStudents({
        feature: 'messaging',
        type: 'messaging.new_message',
        orgId: teacher.orgId,
        teacherId: teacher.userId,
        studentIds: [s.studentId],
        title: 'New message',
        dedupeKey: 'cnv_same_conversation',
        emailKey,
      });
    expect(await send('msg_1')).toMatchObject({ mode: 'email_only', emailed: 1 });
    expect(await send('msg_2')).toMatchObject({ mode: 'email_only', emailed: 1 });
    const queued = await getDb().select().from(jobs).where(eq(jobs.name, 'platform.send_email'));
    const keys = queued
      .map((j) => (j.payload as { idempotencyKey?: string }).idempotencyKey)
      .filter((k): k is string => !!k && k.includes('cnv_same_conversation') === false && k.startsWith('messaging.new_message'));
    expect(new Set(keys).size).toBe(2);
  });
});
