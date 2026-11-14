import { and, eq, inArray, isNull } from 'drizzle-orm';
import { invites, students, teacherProfiles, users } from '@/db/schema';
import { newId } from '@/lib/ids';
import type { FeatureSeed } from '@/lib/seed/types';
import { hashInviteToken, inviteTokenFor } from './server/tokens';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Platform demo data: every batch gets a share link (so the invite card and join codes work out of the box),
 * students without an account on DSA Batch 7 have open email invites, and BrightPath has a pending teacher invite.
 * Teachers seeded as onboarded also get `users.onboardedAt`. BrightPath's teachers last worked in BrightPath, so the
 * demo opens Priya (and Rahul, Fatima) there even on a fresh device.
 */
export const seed: FeatureSeed = async ({ db, world, log }) => {
  const teacherIds = world.teachers.map((t) => t.userId);
  await db.update(users).set({ onboardedAt: world.now }).where(inArray(users.id, teacherIds));
  await db
    .update(teacherProfiles)
    .set({ exams: ['Placement prep'], institutionKind: 'Coaching institute' })
    .where(eq(teacherProfiles.userId, world.institute.ownerId));
  const brightPathTeachers = world.teachers.filter((t) => t.key !== 'elena').map((t) => t.userId);
  await db
    .update(teacherProfiles)
    .set({ lastActiveOrgId: world.institute.orgId })
    .where(inArray(teacherProfiles.userId, brightPathTeachers));

  const rows: (typeof invites.$inferInsert)[] = [];
  for (const b of world.batches) {
    const id = newId('inv');
    rows.push({
      id,
      orgId: b.orgId,
      kind: 'batch',
      role: 'student',
      batchId: b.batchId,
      tokenHash: hashInviteToken(inviteTokenFor(id)),
      invitedById: b.teacherId,
      maxUses: null,
      useCount: b.studentKeys.length > 3 ? 3 : 0,
      expiresAt: new Date(world.now.getTime() + 14 * DAY),
    });
  }

  const dsa = world.batches.find((b) => b.key === 'dsa7');
  if (dsa) {
    const pending = await db
      .select({ id: students.id, email: students.email })
      .from(students)
      .where(and(eq(students.orgId, dsa.orgId), isNull(students.userId)));
    const emails = pending.filter((s) =>
      ['rohan.gupta@student.example', 'diya.menon@student.example'].includes(s.email),
    );
    for (const s of emails) {
      const id = newId('inv');
      rows.push({
        id,
        orgId: dsa.orgId,
        kind: 'batch',
        role: 'student',
        batchId: dsa.batchId,
        email: s.email,
        tokenHash: hashInviteToken(inviteTokenFor(id)),
        invitedById: dsa.teacherId,
        maxUses: 1,
        expiresAt: new Date(world.now.getTime() + 10 * DAY),
        lastSentAt: new Date(world.now.getTime() - 4 * DAY),
        message: 'See you in Saturday’s graphs class!',
      });
    }
    if (emails.length) {
      await db
        .update(students)
        .set({ invitedAt: new Date(world.now.getTime() - 4 * DAY) })
        .where(
          inArray(
            students.id,
            emails.map((s) => s.id),
          ),
        );
    }
  }

  const teacherInvite = newId('inv');
  rows.push({
    id: teacherInvite,
    orgId: world.institute.orgId,
    kind: 'workspace',
    role: 'teacher',
    email: 'nisha.kapoor@brightpath.example',
    tokenHash: hashInviteToken(inviteTokenFor(teacherInvite)),
    invitedById: world.institute.ownerId,
    maxUses: 1,
    expiresAt: new Date(world.now.getTime() + 12 * DAY),
    lastSentAt: new Date(world.now.getTime() - 2 * DAY),
    message: 'Join us to teach the NEET biology batch.',
  });

  await db.insert(invites).values(rows);
  log(
    `${rows.length} invites (a share link per batch, email invites on DSA Batch 7, a teacher invite to BrightPath)`,
  );
};
