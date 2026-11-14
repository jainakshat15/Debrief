import 'server-only';
import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import {
  batches,
  batchTeachers,
  classBatches,
  classes,
  conversationMembers,
  conversations,
  enrollments,
  students,
  users,
} from '@/db/schema';
import type { StudentContext, TeacherContext } from '@/lib/context';
import { getDb, type Db } from '@/lib/db';
import { featureDisabled, notFound } from '@/lib/errors';
import { requireFeature, studentFeaturesFor } from '@/lib/features/engine';
import type { ParticipantRole } from './rules';

export type MessagingContext = TeacherContext | StudentContext;
export type ConversationRow = typeof conversations.$inferSelect;

export interface Participant {
  userId: string;
  role: ParticipantRole;
  name: string;
  /** Read state starts here for people who join a batch or class later. */
  joinedAt: Date;
  /** Roster id (students only). */
  studentId: string | null;
}

/**
 * Everyone in a conversation right now. Direct and group chats have explicit members; batch chats follow the batch
 * (its teachers and actively enrolled students with an account) and class chats follow the class list (host
 * teacher and the students of the class's batches), so students who join later are in automatically and students
 * who leave lose access.
 */
export async function participantsOf(conv: ConversationRow, db: Db = getDb()): Promise<Participant[]> {
  if (conv.kind === 'direct' || conv.kind === 'group') {
    const rows = await db
      .select({
        userId: conversationMembers.userId,
        role: conversationMembers.role,
        name: users.name,
        joinedAt: conversationMembers.joinedAt,
      })
      .from(conversationMembers)
      .innerJoin(users, eq(users.id, conversationMembers.userId))
      .where(eq(conversationMembers.conversationId, conv.id));
    return rows.map((r) => ({ ...r, studentId: null }));
  }
  let batchIds: string[] = [];
  const teachers: Participant[] = [];
  if (conv.kind === 'batch' && conv.batchId) {
    batchIds = [conv.batchId];
    const rows = await db
      .select({ userId: batchTeachers.userId, name: users.name, joinedAt: batchTeachers.createdAt })
      .from(batchTeachers)
      .innerJoin(users, eq(users.id, batchTeachers.userId))
      .where(eq(batchTeachers.batchId, conv.batchId));
    teachers.push(...rows.map((r) => ({ ...r, role: 'teacher' as const, studentId: null })));
  } else if (conv.kind === 'class' && conv.classId) {
    const [cls] = await db
      .select({ teacherId: classes.teacherId, name: users.name, createdAt: classes.createdAt })
      .from(classes)
      .innerJoin(users, eq(users.id, classes.teacherId))
      .where(eq(classes.id, conv.classId))
      .limit(1);
    if (cls) teachers.push({ userId: cls.teacherId, name: cls.name, joinedAt: cls.createdAt, role: 'teacher', studentId: null });
    const rows = await db
      .select({ batchId: classBatches.batchId })
      .from(classBatches)
      .where(eq(classBatches.classId, conv.classId));
    batchIds = rows.map((r) => r.batchId);
  }
  if (batchIds.length === 0) return teachers;
  const studentRows = await db
    .select({
      userId: students.userId,
      name: students.name,
      joinedAt: enrollments.joinedAt,
      studentId: students.id,
    })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .innerJoin(batches, eq(batches.id, enrollments.batchId))
    .where(
      and(
        inArray(enrollments.batchId, batchIds),
        eq(enrollments.status, 'active'),
        isNotNull(students.userId),
        isNull(students.archivedAt),
        isNull(batches.archivedAt),
        eq(students.orgId, conv.orgId),
      ),
    );
  const seen = new Set(teachers.map((t) => t.userId));
  const out = [...teachers];
  for (const s of studentRows) {
    if (!s.userId || seen.has(s.userId)) continue;
    seen.add(s.userId);
    out.push({ userId: s.userId, name: s.name, joinedAt: s.joinedAt, role: 'student', studentId: s.studentId });
  }
  return out;
}

/** Messaging (and the portal, for students) must be on for the conversation's owning teacher. */
export async function assertConversationFeature(ctx: MessagingContext, conv: ConversationRow): Promise<void> {
  if (ctx.kind === 'teacher') {
    requireFeature(ctx, 'messaging');
    return;
  }
  const owner = conv.teacherId ? { teacherId: conv.teacherId, orgId: conv.orgId } : null;
  if (!owner || !ctx.teachers.some((t) => t.teacherId === owner.teacherId && t.orgId === owner.orgId)) {
    throw notFound('Conversation');
  }
  const side = await studentFeaturesFor(owner);
  if (!side.features.has('messaging')) throw featureDisabled('messaging');
  if (!side.portal) throw featureDisabled('student_portal');
}

/**
 * Loads a conversation the viewer may open, with their role in it. Other workspaces, conversations the viewer isn't
 * part of, and other students' chats are NOT_FOUND (existence isn't revealed).
 */
export async function loadConversationFor(
  ctx: MessagingContext,
  conversationId: string,
  db: Db = getDb(),
): Promise<{ conv: ConversationRow; role: ParticipantRole; participants: Participant[] }> {
  const [conv] = await db.select().from(conversations).where(eq(conversations.id, conversationId)).limit(1);
  if (!conv) throw notFound('Conversation');
  if (ctx.kind === 'teacher' && conv.orgId !== ctx.orgId) throw notFound('Conversation');
  if (ctx.kind === 'student' && !ctx.rosters.some((r) => r.orgId === conv.orgId)) throw notFound('Conversation');
  const participants = await participantsOf(conv, db);
  const me = participants.find((p) => p.userId === ctx.userId);
  if (!me) throw notFound('Conversation');
  const role: ParticipantRole = ctx.kind === 'student' ? 'student' : me.role;
  if (ctx.kind === 'student' && me.role !== 'student') throw notFound('Conversation');
  await assertConversationFeature(ctx, conv);
  return { conv, role, participants };
}

/** Makes sure every participant has a member row (read state); new rows start reading from when they joined. */
export async function syncMembers(conv: ConversationRow, participants: readonly Participant[], db: Db = getDb()) {
  if (participants.length === 0) return;
  await db
    .insert(conversationMembers)
    .values(
      participants.map((p) => ({
        conversationId: conv.id,
        userId: p.userId,
        orgId: conv.orgId,
        role: p.role,
        joinedAt: p.joinedAt > conv.createdAt ? p.joinedAt : conv.createdAt,
      })),
    )
    .onConflictDoNothing();
}
