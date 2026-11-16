import 'server-only';
import { hashPassword } from 'better-auth/crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  accounts,
  batches,
  batchTeachers,
  classBatches,
  classes,
  classInvites,
  enrollments,
  memberships,
  organizations,
  students,
  teacherFeatures,
  teacherProfiles,
  users,
  type BatchKind,
  type MembershipRole,
  type StudentSource,
} from '@/db/schema';
import { getDb, withTransaction, type Db } from '@/lib/db';
import { conflict, notFound, validation } from '@/lib/errors';
import type { FeatureKey } from '@/lib/features/keys';
import { randomToken } from '@/lib/ids';

/**
 * Core tenancy services (accounts, workspaces, rosters, batches). Used by onboarding, invites, the admin console,
 * scripts and test factories. All writes are idempotent where it makes sense.
 *
 * Invariants:
 * - every teacher has exactly one personal workspace (owner + teacher roles);
 * - a student with an account is a `student` member of every workspace whose roster links them;
 * - every batch has at least one lead teacher (batch_teachers).
 */

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function slugify(input: string): string {
  return (
    input
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'workspace'
  );
}

/** A slug not used by any organization: "brightpath-academy", "brightpath-academy-x3k9". */
export async function uniqueSlug(base: string, db: Db = getDb()): Promise<string> {
  const root = slugify(base);
  for (let i = 0; i < 6; i++) {
    const candidate =
      i === 0
        ? root
        : `${root}-${randomToken(4)
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '')
            .slice(0, 4)}`;
    const [hit] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.slug, candidate))
      .limit(1);
    if (!hit) return candidate;
  }
  throw conflict('Could not find a free workspace address. Try another name.');
}

// ---------------------------------------------------------------- users

export interface CreateUserInput {
  name: string;
  email: string;
  /** When given, a credential account is created (scripts/tests; the app signs up through Better Auth). */
  password?: string;
  emailVerified?: boolean;
  platformRole?: 'admin' | null;
  timeZone?: string;
}

/** Creates a user directly (scripts, seed, tests). Fails with CONFLICT when the email exists. */
export async function createUserRecord(input: CreateUserInput, db: Db = getDb()) {
  const email = normalizeEmail(input.email);
  return withTransaction(async (tx) => {
    const [existing] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing) throw conflict('An account with this email already exists.');
    const [user] = await tx
      .insert(users)
      .values({
        name: input.name.trim(),
        email,
        emailVerified: input.emailVerified ?? true,
        platformRole: input.platformRole ?? null,
        timeZone: input.timeZone ?? 'Asia/Kolkata',
      })
      .returning();
    if (!user) throw new Error('createUserRecord: insert returned nothing');
    if (input.password) {
      if (input.password.length < 8) throw validation({ password: ['Use at least 8 characters'] });
      await tx.insert(accounts).values({
        accountId: user.id,
        providerId: 'credential',
        userId: user.id,
        password: await hashPassword(input.password),
      });
    }
    return user;
  }, db);
}

export async function setPlatformRole(userId: string, role: 'admin' | null, db: Db = getDb()) {
  const rows = await db
    .update(users)
    .set({ platformRole: role })
    .where(eq(users.id, userId))
    .returning({ id: users.id });
  if (!rows.length) throw notFound('User');
}

// ---------------------------------------------------------------- workspaces

async function addRole(
  orgId: string,
  userId: string,
  role: MembershipRole,
  db: Db,
  invitedById?: string | null,
) {
  await db
    .insert(memberships)
    .values({ orgId, userId, role, invitedById: invitedById ?? null })
    .onConflictDoUpdate({
      target: [memberships.orgId, memberships.userId, memberships.role],
      set: { status: 'active', updatedAt: new Date() },
    });
}

/** Adds (or re-activates) a role in a workspace. */
export async function addMember(
  orgId: string,
  userId: string,
  role: MembershipRole,
  options: { invitedById?: string | null; db?: Db } = {},
): Promise<void> {
  await addRole(orgId, userId, role, options.db ?? getDb(), options.invitedById);
}

/** Removes one role (soft: membership status → suspended). */
export async function removeMemberRole(
  orgId: string,
  userId: string,
  role: MembershipRole,
  db: Db = getDb(),
) {
  await db
    .update(memberships)
    .set({ status: 'suspended' })
    .where(and(eq(memberships.orgId, orgId), eq(memberships.userId, userId), eq(memberships.role, role)));
}

/**
 * Makes `userId` a teacher with a personal workspace (idempotent): org(type personal) + owner/teacher roles +
 * teacher profile. Returns the personal workspace id.
 */
export async function ensureTeacher(
  userId: string,
  options: { workspaceName?: string; db?: Db } = {},
): Promise<{ orgId: string; created: boolean }> {
  return withTransaction(async (tx) => {
    const [user] = await tx
      .select({ id: users.id, name: users.name, timeZone: users.timeZone })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) throw notFound('User');
    await tx.insert(teacherProfiles).values({ userId }).onConflictDoNothing();
    const [existing] = await tx
      .select({ id: organizations.id })
      .from(organizations)
      .where(and(eq(organizations.ownerId, userId), eq(organizations.type, 'personal')))
      .limit(1);
    if (existing) {
      await addRole(existing.id, userId, 'owner', tx);
      await addRole(existing.id, userId, 'teacher', tx);
      return { orgId: existing.id, created: false };
    }
    const name = options.workspaceName?.trim() || `${user.name}'s classes`;
    const [org] = await tx
      .insert(organizations)
      .values({
        type: 'personal',
        name,
        slug: await uniqueSlug(user.name, tx),
        ownerId: userId,
        timeZone: user.timeZone,
      })
      .returning({ id: organizations.id });
    if (!org) throw new Error('ensureTeacher: insert returned nothing');
    await addRole(org.id, userId, 'owner', tx);
    await addRole(org.id, userId, 'teacher', tx);
    return { orgId: org.id, created: true };
  }, options.db ?? getDb());
}

/** Creates an institute owned by `ownerId` (owner role; add `teacher` separately if they also teach). */
export async function createInstitute(
  input: { name: string; ownerId: string; slug?: string; timeZone?: string; brandColor?: string | null },
  db: Db = getDb(),
): Promise<{ orgId: string; slug: string }> {
  return withTransaction(async (tx) => {
    const slug = input.slug ?? (await uniqueSlug(input.name, tx));
    const [taken] = await tx
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.slug, slug))
      .limit(1);
    if (taken) throw validation({ slug: ['This address is taken'] });
    const [org] = await tx
      .insert(organizations)
      .values({
        type: 'institute',
        name: input.name.trim(),
        slug,
        ownerId: input.ownerId,
        timeZone: input.timeZone ?? 'Asia/Kolkata',
        brandColor: input.brandColor ?? null,
      })
      .returning({ id: organizations.id });
    if (!org) throw new Error('createInstitute: insert returned nothing');
    await addRole(org.id, input.ownerId, 'owner', tx);
    return { orgId: org.id, slug };
  }, db);
}

// ---------------------------------------------------------------- rosters and batches

export async function createBatch(
  input: {
    orgId: string;
    name: string;
    teacherId: string;
    kind?: BatchKind;
    expectedSize?: number | null;
    color?: (typeof batches.$inferInsert)['color'];
  },
  db: Db = getDb(),
): Promise<{ batchId: string }> {
  return withTransaction(async (tx) => {
    const [dupe] = await tx
      .select({ id: batches.id })
      .from(batches)
      .where(and(eq(batches.orgId, input.orgId), eq(batches.name, input.name.trim())))
      .limit(1);
    if (dupe) throw validation({ name: ['A batch with this name already exists'] });
    const [batch] = await tx
      .insert(batches)
      .values({
        orgId: input.orgId,
        name: input.name.trim(),
        kind: input.kind ?? 'cohort',
        expectedSize: input.expectedSize ?? null,
        createdById: input.teacherId,
        ...(input.color ? { color: input.color } : {}),
      })
      .returning({ id: batches.id });
    if (!batch) throw new Error('createBatch: insert returned nothing');
    await tx
      .insert(batchTeachers)
      .values({ batchId: batch.id, userId: input.teacherId, orgId: input.orgId, role: 'lead' });
    return { batchId: batch.id };
  }, db);
}

/** Adds a person to a workspace roster (upsert by email). Links the account and membership when `userId` is given. */
export async function upsertRosterStudent(
  input: {
    orgId: string;
    name: string;
    email: string;
    phone?: string | null;
    userId?: string | null;
    addedVia?: StudentSource;
    addedById?: string | null;
  },
  db: Db = getDb(),
): Promise<{ studentId: string; created: boolean }> {
  const email = normalizeEmail(input.email);
  return withTransaction(async (tx) => {
    const [existing] = await tx
      .select({ id: students.id, userId: students.userId })
      .from(students)
      .where(and(eq(students.orgId, input.orgId), eq(students.email, email)))
      .limit(1);
    let studentId: string;
    let created = false;
    if (existing) {
      studentId = existing.id;
      await tx
        .update(students)
        .set({
          archivedAt: null,
          ...(input.phone ? { phone: input.phone } : {}),
        })
        .where(eq(students.id, existing.id));
    } else {
      const [row] = await tx
        .insert(students)
        .values({
          orgId: input.orgId,
          name: input.name.trim(),
          email,
          phone: input.phone ?? null,
          addedVia: input.addedVia ?? 'manual',
          addedById: input.addedById ?? null,
        })
        .returning({ id: students.id });
      if (!row) throw new Error('upsertRosterStudent: insert returned nothing');
      studentId = row.id;
      created = true;
    }
    if (input.userId) await linkStudentAccount({ studentId, userId: input.userId }, tx);
    return { studentId, created };
  }, db);
}

/** Links a roster entry to an account and makes the user a `student` member of that workspace. */
export async function linkStudentAccount(input: { studentId: string; userId: string }, db: Db = getDb()) {
  const [row] = await db
    .select({ orgId: students.orgId, userId: students.userId })
    .from(students)
    .where(eq(students.id, input.studentId))
    .limit(1);
  if (!row) throw notFound('Student');
  if (row.userId && row.userId !== input.userId)
    throw conflict('This roster entry belongs to another account.');
  await db
    .update(students)
    .set({ userId: input.userId, joinedAt: sql`coalesce(${students.joinedAt}, now())` })
    .where(eq(students.id, input.studentId));
  await addRole(row.orgId, input.userId, 'student', db);
}

export async function enrollStudent(
  input: { batchId: string; studentId: string },
  db: Db = getDb(),
): Promise<void> {
  const [batch] = await db
    .select({ orgId: batches.orgId })
    .from(batches)
    .where(eq(batches.id, input.batchId))
    .limit(1);
  const [student] = await db
    .select({ orgId: students.orgId })
    .from(students)
    .where(eq(students.id, input.studentId))
    .limit(1);
  if (!batch) throw notFound('Batch');
  if (!student || student.orgId !== batch.orgId) throw notFound('Student');
  await db
    .insert(enrollments)
    .values({ batchId: input.batchId, studentId: input.studentId, orgId: batch.orgId })
    .onConflictDoUpdate({
      target: [enrollments.batchId, enrollments.studentId],
      set: { status: 'active', removedAt: null },
    });
}

/**
 * Ends a student's enrollment in a batch (teacher removes them, or they leave) and withdraws the invites to the
 * batch's **upcoming** classes that came with it — unless the student is still in another batch of that class.
 * Past classes and all their work stay. Returns false when there was no active enrollment.
 */
export async function endEnrollment(
  input: { orgId: string; batchId: string; studentId: string },
  db: Db = getDb(),
): Promise<boolean> {
  return withTransaction(async (tx) => {
    const ended = await tx
      .update(enrollments)
      .set({ status: 'removed', removedAt: new Date() })
      .where(
        and(
          eq(enrollments.orgId, input.orgId),
          eq(enrollments.batchId, input.batchId),
          eq(enrollments.studentId, input.studentId),
          eq(enrollments.status, 'active'),
        ),
      )
      .returning({ studentId: enrollments.studentId });
    if (!ended.length) return false;
    const upcomingOfBatch = tx
      .select({ id: classBatches.classId })
      .from(classBatches)
      .innerJoin(classes, eq(classes.id, classBatches.classId))
      .where(
        and(
          eq(classBatches.batchId, input.batchId),
          eq(classes.status, 'scheduled'),
          sql`${classes.startsAt} > now()`,
        ),
      );
    const stillViaAnotherBatch = tx
      .select({ id: classBatches.classId })
      .from(classBatches)
      .innerJoin(enrollments, eq(enrollments.batchId, classBatches.batchId))
      .where(and(eq(enrollments.studentId, input.studentId), eq(enrollments.status, 'active')));
    await tx
      .delete(classInvites)
      .where(
        and(
          eq(classInvites.orgId, input.orgId),
          eq(classInvites.studentId, input.studentId),
          inArray(classInvites.classId, upcomingOfBatch),
          sql`${classInvites.classId} not in ${stillViaAnotherBatch}`,
        ),
      );
    return true;
  }, db);
}

// ---------------------------------------------------------------- feature selection

/** Replaces a teacher's selection (callers validate with `validateTeacherSelection` first). */
export async function setTeacherFeatures(
  userId: string,
  keys: readonly FeatureKey[],
  db: Db = getDb(),
): Promise<void> {
  await withTransaction(async (tx) => {
    await tx.delete(teacherFeatures).where(eq(teacherFeatures.userId, userId));
    if (keys.length)
      await tx
        .insert(teacherFeatures)
        .values([...new Set(keys)].map((featureKey) => ({ userId, featureKey })));
  }, db);
}

export async function getUsersByEmail(emails: readonly string[], db: Db = getDb()) {
  if (emails.length === 0) return [];
  return db
    .select()
    .from(users)
    .where(inArray(users.email, emails.map(normalizeEmail)));
}
