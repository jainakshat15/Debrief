import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { flushAfter } from '../../../tests/support/setup';
import { classBatches, classes, jobs, messages, notifications } from '@/db/schema';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { canReadFile } from './file-access';
import { sendMessageAction, startChatAction } from './actions';
import {
  deleteMessage,
  getConversation,
  listConversations,
  listMessages,
  markConversationRead,
  messageTeacher,
  openBatchChat,
  sendMessage,
  setAnnouncementOnly,
  setMemberFlags,
  startChatWithStudents,
  totalUnread,
  waitingForReply,
} from './server/conversations';
import { canDeleteMessage, canPost, canStartDirect, countUnread, directKeyFor, isRateLimited } from './server/rules';

const ALL: FeatureKey[] = ['messaging', 'notifications', 'student_portal'];

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));

async function world() {
  const teacher = await makeTeacher({ features: ALL, name: 'Priya Sharma' });
  const sneha = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Sneha Iyer' });
  const aarav = await makeStudent({
    orgId: teacher.orgId,
    teacherId: teacher.userId,
    batchId: sneha.batchId,
    name: 'Aarav Patel',
  });
  const asTeacher = async () => {
    actAs(teacher.user, { workspace: teacher.orgId });
    return getTeacherContext();
  };
  const asStudent = async (s: { user: { id: string; name: string; email: string } }) => {
    actAs(s.user);
    return getStudentContext();
  };
  return { teacher, sneha, aarav, asTeacher, asStudent };
}

describe('rules (pure)', () => {
  it('students only start direct chats with teachers', () => {
    expect(canStartDirect('student', 'teacher')).toBe(true);
    expect(canStartDirect('student', 'student')).toBe(false);
    expect(canStartDirect('teacher', 'student')).toBe(true);
  });
  it('announcement-only batch chats accept teacher posts only', () => {
    expect(canPost({ role: 'student', kind: 'batch', announcementOnly: true })).toBe(false);
    expect(canPost({ role: 'teacher', kind: 'batch', announcementOnly: true })).toBe(true);
    expect(canPost({ role: 'student', kind: 'batch', announcementOnly: false })).toBe(true);
    expect(canPost({ role: 'student', kind: 'direct', announcementOnly: true })).toBe(true);
  });
  it('deletion: own messages, or a teacher moderating a shared chat', () => {
    expect(canDeleteMessage({ viewerId: 'a', viewerRole: 'student', authorId: 'a', kind: 'batch' })).toBe(true);
    expect(canDeleteMessage({ viewerId: 'a', viewerRole: 'student', authorId: 'b', kind: 'batch' })).toBe(false);
    expect(canDeleteMessage({ viewerId: 't', viewerRole: 'teacher', authorId: 'b', kind: 'batch' })).toBe(true);
    expect(canDeleteMessage({ viewerId: 't', viewerRole: 'teacher', authorId: 'b', kind: 'direct' })).toBe(false);
  });
  it('counts unread after the read mark, excluding own and deleted messages', () => {
    const at = (m: number) => new Date(Date.UTC(2026, 10, 14, 10, m));
    const member = { userId: 'me', lastReadAt: at(5), joinedAt: at(0) };
    const list = [
      { authorId: 'x', createdAt: at(1), deletedAt: null },
      { authorId: 'x', createdAt: at(6), deletedAt: null },
      { authorId: 'me', createdAt: at(7), deletedAt: null },
      { authorId: 'x', createdAt: at(8), deletedAt: at(9) },
      { authorId: 'x', createdAt: at(9), deletedAt: null },
    ];
    expect(countUnread(list, member)).toBe(2);
    expect(countUnread(list, { ...member, lastReadAt: null })).toBe(3);
  });
  it('direct keys are order-independent; rate limit trips at the max', () => {
    expect(directKeyFor('b', 'a')).toBe(directKeyFor('a', 'b'));
    expect(isRateLimited(19)).toBe(false);
    expect(isRateLimited(20)).toBe(true);
  });
});

describe('conversations', () => {
  it('teacher ↔ student direct chat: unread counts, read receipts and the reply counter', async () => {
    const w = await world();
    const tctx = await w.asTeacher();
    const { conversationId } = await startChatWithStudents(tctx, { studentIds: [w.sneha.studentId] });
    // Reusing: opening the same student again returns the same chat.
    expect((await startChatWithStudents(tctx, { studentIds: [w.sneha.studentId] })).conversationId).toBe(conversationId);

    const sctx = await w.asStudent(w.sneha);
    await sendMessage(sctx, { conversationId, body: 'Is my visited check in the wrong place?' });
    await flushAfter();
    await sendMessage(sctx, { conversationId, body: 'Should I submit DFS today?' });

    const tctx2 = await w.asTeacher();
    const list = await listConversations(tctx2);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ title: 'Sneha Iyer', unread: 2, kind: 'direct' });
    expect(await totalUnread(tctx2)).toBe(2);
    expect(await waitingForReply({ userId: w.teacher.userId, orgId: w.teacher.orgId })).toMatchObject({ count: 1 });

    // The teacher got one (deduped) notification for the conversation (sent after the response).
    await flushAfter();
    const ntf = await getDb().select().from(notifications).where(eq(notifications.userId, w.teacher.userId));
    expect(ntf).toHaveLength(1);
    expect(ntf[0]).toMatchObject({ type: 'messaging.new_message', href: `/teach/messages?c=${conversationId}` });

    await markConversationRead(tctx2, conversationId);
    expect(await totalUnread(tctx2)).toBe(0);
    const [n] = await getDb().select().from(notifications).where(eq(notifications.userId, w.teacher.userId));
    expect(n?.readAt).not.toBeNull();

    await sendMessage(tctx2, { conversationId, body: 'Mark it visited when you push it.' });
    expect(await waitingForReply({ userId: w.teacher.userId, orgId: w.teacher.orgId })).toMatchObject({ count: 0 });

    const sctx2 = await w.asStudent(w.sneha);
    expect(await totalUnread(sctx2)).toBe(1);
    const detail = await getConversation(sctx2, conversationId);
    expect(detail).toMatchObject({ kind: 'direct', title: 'Priya Sharma', canPost: true, role: 'student' });
    // Read receipt: the teacher has read up to their own reply.
    expect(detail.seenBy[0]?.lastReadAt).not.toBeNull();
    const msgs = await listMessages(sctx2, conversationId);
    expect(msgs.map((m) => m.mine)).toEqual([true, true, false]);
    expect(msgs[2]).toMatchObject({ authorRole: 'teacher', authorName: 'Priya Sharma' });
  });

  it('students cannot read other students’ direct chats or open chats with students', async () => {
    const w = await world();
    const tctx = await w.asTeacher();
    const { conversationId } = await startChatWithStudents(tctx, { studentIds: [w.sneha.studentId] });
    const actx = await w.asStudent(w.aarav);
    await expect(listMessages(actx, conversationId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(sendMessage(actx, { conversationId, body: 'hi' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await listConversations(actx)).toHaveLength(0);
    // Students can only start chats with their teachers.
    await expect(messageTeacher(actx, { teacherId: w.sneha.userId, orgId: w.teacher.orgId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const action = await startChatAction({ mode: 'students', studentIds: [w.sneha.studentId] });
    expect(action).toMatchObject({ ok: false });
    const ok = await messageTeacher(actx, { teacherId: w.teacher.userId, orgId: w.teacher.orgId });
    expect(ok.conversationId).not.toBe(conversationId);
  });

  it('batch chats follow the batch, can be announcement-only and moderated', async () => {
    const w = await world();
    const tctx = await w.asTeacher();
    const { conversationId } = await openBatchChat(tctx, w.sneha.batchId);
    await sendMessage(tctx, { conversationId, body: 'Welcome to the batch chat.' });

    // A student added later sees the chat; earlier messages don't count as unread for them.
    const late = await makeStudent({ orgId: w.teacher.orgId, teacherId: w.teacher.userId, batchId: w.sneha.batchId });
    const lctx = await w.asStudent(late);
    expect((await listConversations(lctx)).map((c) => c.id)).toEqual([conversationId]);
    expect(await totalUnread(lctx)).toBe(0);

    const sctx = await w.asStudent(w.sneha);
    expect(await totalUnread(sctx)).toBe(1);
    const reply = await sendMessage(sctx, { conversationId, body: 'Will the recording stay up?' });

    const tctx2 = await w.asTeacher();
    await setAnnouncementOnly(tctx2, conversationId, true);
    const sctx2 = await w.asStudent(w.aarav);
    await expect(sendMessage(sctx2, { conversationId, body: 'hello' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await getConversation(sctx2, conversationId)).canPost).toBe(false);
    // Students can't moderate; the teacher can delete a student's message.
    await expect(deleteMessage(sctx2, reply.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await deleteMessage(await w.asTeacher(), reply.id);
    const [row] = await getDb().select().from(messages).where(eq(messages.id, reply.id));
    expect(row).toMatchObject({ body: '' });
    expect(row?.deletedAt).not.toBeNull();

    // Another batch's student can't read it.
    const other = await makeStudent({ orgId: w.teacher.orgId, teacherId: w.teacher.userId });
    await expect(listMessages(await w.asStudent(other), conversationId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('muted chats do not add to the unread total; sending is rate limited', async () => {
    const w = await world();
    const tctx = await w.asTeacher();
    const { conversationId } = await openBatchChat(tctx, w.sneha.batchId);
    await sendMessage(tctx, { conversationId, body: 'One' });
    const sctx = await w.asStudent(w.sneha);
    expect(await totalUnread(sctx)).toBe(1);
    await setMemberFlags(sctx, conversationId, { muted: true });
    expect(await totalUnread(await w.asStudent(w.sneha))).toBe(0);

    const tctx2 = await w.asTeacher();
    for (let i = 0; i < 19; i++) await sendMessage(tctx2, { conversationId, body: `m${i}` });
    await expect(sendMessage(tctx2, { conversationId, body: 'too many' })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
  });

  it('classes get a chat automatically for the host and the class list', async () => {
    const w = await world();
    const [cls] = await getDb()
      .insert(classes)
      .values({ orgId: w.teacher.orgId, teacherId: w.teacher.userId, title: 'Graphs II', startsAt: new Date(Date.now() + 3_600_000) })
      .returning();
    await getDb().insert(classBatches).values({ classId: cls?.id as string, batchId: w.sneha.batchId, orgId: w.teacher.orgId });
    const tlist = await listConversations(await w.asTeacher());
    const classChat = tlist.find((c) => c.kind === 'class');
    expect(classChat).toMatchObject({ title: 'Graphs II' });
    const slist = await listConversations(await w.asStudent(w.aarav));
    expect(slist.map((c) => c.id)).toContain(classChat?.id);
    await sendMessage(await w.asStudent(w.aarav), { conversationId: classChat?.id ?? '', body: 'Positive weights only?' });
    expect(await waitingForReply({ userId: w.teacher.userId, orgId: w.teacher.orgId })).toMatchObject({ count: 1 });
  });

  it('group chats contain only the picked students', async () => {
    const w = await world();
    const third = await makeStudent({ orgId: w.teacher.orgId, teacherId: w.teacher.userId, batchId: w.sneha.batchId });
    const tctx = await w.asTeacher();
    const res = await startChatWithStudents(tctx, {
      studentIds: [w.sneha.studentId, w.aarav.studentId],
      name: 'Mid-term revision',
    });
    expect(res.kind).toBe('group');
    expect((await listConversations(await w.asStudent(w.sneha)))[0]).toMatchObject({ title: 'Mid-term revision' });
    await expect(listMessages(await w.asStudent(third), res.conversationId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('when the portal is off, students get the message by email instead', async () => {
    const w = await world();
    await setTeacherFeatures(w.teacher.userId, ['messaging', 'notifications']);
    const tctx = await w.asTeacher();
    const { conversationId } = await openBatchChat(tctx, w.sneha.batchId);
    await sendMessage(tctx, { conversationId, body: 'Class moved to 7 PM.' });
    await flushAfter();
    const studentNtf = await getDb().select().from(notifications).where(eq(notifications.userId, w.sneha.userId));
    expect(studentNtf).toHaveLength(0);
    const emails = await getDb().select().from(jobs).where(eq(jobs.name, 'platform.send_email'));
    const toSneha = emails.filter((j) => JSON.stringify(j.payload).includes(w.sneha.user.email));
    expect(toSneha).toHaveLength(1);
    expect(JSON.stringify(toSneha[0]?.payload)).toContain('Class moved to 7 PM.');
    // …and can't open the chat in /learn.
    await expect(listMessages(await w.asStudent(w.sneha), conversationId)).rejects.toMatchObject({
      code: 'FEATURE_DISABLED',
    });
    expect(await listConversations(await w.asStudent(w.sneha))).toHaveLength(0);
  });
});

describe('gating and tenancy', () => {
  it('is blocked when messaging is off at platform, institute-equivalent selection, or for the teacher', async () => {
    const w = await world();
    const tctx = await w.asTeacher();
    const { conversationId } = await startChatWithStudents(tctx, { studentIds: [w.sneha.studentId] });

    // Teacher deselects messaging.
    await setTeacherFeatures(w.teacher.userId, ['notifications', 'student_portal']);
    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    const r = await sendMessageAction({ as: 'teacher', conversationId, body: 'hi' });
    expect(r).toMatchObject({ ok: false, error: { code: 'FEATURE_DISABLED' } });
    actAs(w.sneha.user);
    const rs = await sendMessageAction({ as: 'student', conversationId, body: 'hi' });
    expect(rs).toMatchObject({ ok: false, error: { code: 'FEATURE_DISABLED' } });
    await setTeacherFeatures(w.teacher.userId, ALL);

    // Platform switch off.
    await platformOn(['messaging'], 'off');
    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    expect(await sendMessageAction({ as: 'teacher', conversationId, body: 'hi' })).toMatchObject({
      ok: false,
      error: { code: 'FEATURE_DISABLED' },
    });
    await platformOn(['messaging']);
    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    expect(await sendMessageAction({ as: 'teacher', conversationId, body: 'back on' })).toMatchObject({ ok: true });
  });

  it('another workspace’s teacher and students cannot see the chat', async () => {
    const w = await world();
    const tctx = await w.asTeacher();
    const { conversationId } = await startChatWithStudents(tctx, { studentIds: [w.sneha.studentId] });
    const other = await makeTeacher({ features: ALL });
    const otherStudent = await makeStudent({ orgId: other.orgId, teacherId: other.userId });
    actAs(other.user, { workspace: other.orgId });
    const octx = await getTeacherContext();
    await expect(getConversation(octx, conversationId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(startChatWithStudents(octx, { studentIds: [w.sneha.studentId] })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(openBatchChat(octx, w.sneha.batchId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    actAs(otherStudent.user);
    await expect(listMessages(await getStudentContext(), conversationId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('attachments (review #12)', () => {
  it('stop downloading once messaging is off for the conversation teacher', async () => {
    const w = await world();
    const tctx = await w.asTeacher();
    const { conversationId } = await openBatchChat(tctx, w.sneha.batchId);
    const fileId = 'fil_01review12attachment0000';
    await getDb().insert(messages).values({
      orgId: w.teacher.orgId,
      conversationId,
      authorId: w.teacher.userId,
      body: 'Notes attached',
      fileIds: [fileId],
    });
    const req = (userId: string) => ({
      file: { id: fileId, orgId: w.teacher.orgId, ownerId: w.teacher.userId, purpose: 'message_attachment', feature: 'messaging' },
      viewer: { userId, isPlatformAdmin: false },
    });
    expect(await canReadFile(req(w.sneha.userId))).toBe(true);
    await setTeacherFeatures(w.teacher.userId, ['notifications', 'student_portal']);
    expect(await canReadFile(req(w.sneha.userId))).toBe(false);
    expect(await canReadFile(req(w.teacher.userId))).toBe(false);
  });
});
