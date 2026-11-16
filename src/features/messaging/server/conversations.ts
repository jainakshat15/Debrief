import 'server-only';
import { after } from 'next/server';
import { and, asc, desc, eq, gt, gte, ilike, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import {
  batches,
  batchTeachers,
  classBatches,
  classes,
  conversationMembers,
  conversations,
  enrollments,
  files,
  messages,
  organizations,
  students,
  teacherProfiles,
  users,
  type ConversationKind,
  type MessageRefType,
} from '@/db/schema';
import { getDb, withTransaction, type Db } from '@/lib/db';
import { conflict, forbidden, notFound, rateLimited, validation } from '@/lib/errors';
import { requireFeature, studentFeaturesFor } from '@/lib/features/engine';
import { logger } from '@/lib/logger';
import { track } from '@/lib/usage';
import { markReadByKey, notifyUsers } from '@/features/notifications';
import { deliverToStudents } from '@/features/student_portal';
// Optional integration: class_qa questions and transcript comments as cards in class chats (class_qa checks its own
// switch for the class's teacher and returns [] when it is off).
import { classChatCards, type ClassChatCard } from '@/features/class_qa';
import { clock } from '../format';
import {
  assertConversationFeature,
  loadConversationFor,
  participantsOf,
  syncMembers,
  type ConversationRow,
  type MessagingContext,
  type Participant,
} from './access';
import {
  canDeleteMessage,
  canPost,
  directKeyFor,
  isRateLimited,
  MAX_ATTACHMENTS,
  MESSAGE_MAX_LENGTH,
  SEND_RATE_LIMIT,
  type ParticipantRole,
} from './rules';

export const NEW_MESSAGE_TYPE = 'messaging.new_message';

// ---------------------------------------------------------------- views

export interface ConversationSummary {
  id: string;
  kind: ConversationKind;
  title: string;
  orgId: string;
  orgName: string;
  /** Preview of the newest message ("You: …" / "Sneha: …"). */
  preview: string | null;
  lastMessageAt: string | null;
  unread: number;
  muted: boolean;
  archived: boolean;
  announcementOnly: boolean;
  /** Text searched by the list filter (title + recent message text). */
  searchText: string;
  /** Start of the class (class chats only), so classes of a series can be told apart. */
  classStartsAt: string | null;
}

export interface MessageAttachment {
  fileId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

export interface MessageView {
  id: string;
  authorId: string | null;
  authorName: string;
  authorRole: ParticipantRole | null;
  body: string;
  createdAt: string;
  mine: boolean;
  deleted: boolean;
  canDelete: boolean;
  attachments: MessageAttachment[];
  moment: { classId: string; classTitle: string; atSeconds: number; href: string } | null;
  ref: { type: MessageRefType; id: string; label: string; href: string } | null;
}

export interface ConversationDetail {
  id: string;
  kind: ConversationKind;
  title: string;
  subtitle: string;
  orgId: string;
  name: string | null;
  role: ParticipantRole;
  canPost: boolean;
  announcementOnly: boolean;
  muted: boolean;
  archived: boolean;
  batch: { id: string; name: string } | null;
  class: { id: string; title: string; startsAt: string; href: string } | null;
  contact: { name: string; email: string; detail: string } | null;
  members: { userId: string; name: string; role: ParticipantRole; you: boolean }[];
  /** Read receipts: when the other people last read (direct chats: the other person; others: count). */
  seenBy: { lastReadAt: string | null; userId: string }[];
  canRename: boolean;
  canManageMembers: boolean;
  /** Class chats: the class's questions and transcript comment threads (class_qa on), shown as cards. */
  cards: ClassChatCard[];
}

// ---------------------------------------------------------------- listing

interface Candidate {
  conv: ConversationRow;
  joinedAt: Date;
}

/** Classes get a chat automatically (as in the prototype): ready and scheduled classes of the last 60 days. */
const CLASS_CHAT_STATUSES = ['scheduled', 'ready'] as const;
const CLASS_CHAT_WINDOW_DAYS = 60;

async function ensureClassChats(
  filter: { teacherId: string; orgId: string } | { batchIds: string[] },
  db: Db,
): Promise<void> {
  const since = new Date(Date.now() - CLASS_CHAT_WINDOW_DAYS * 86_400_000);
  const base = and(inArray(classes.status, [...CLASS_CHAT_STATUSES]), gte(classes.startsAt, since), isNull(conversations.id));
  const rows =
    'teacherId' in filter
      ? await db
          .select({ id: classes.id, orgId: classes.orgId, teacherId: classes.teacherId, createdAt: classes.createdAt })
          .from(classes)
          .leftJoin(conversations, eq(conversations.classId, classes.id))
          .where(and(base, eq(classes.teacherId, filter.teacherId), eq(classes.orgId, filter.orgId)))
      : filter.batchIds.length
        ? await db
            .selectDistinct({ id: classes.id, orgId: classes.orgId, teacherId: classes.teacherId, createdAt: classes.createdAt })
            .from(classes)
            .innerJoin(classBatches, eq(classBatches.classId, classes.id))
            .leftJoin(conversations, eq(conversations.classId, classes.id))
            .where(and(base, inArray(classBatches.batchId, filter.batchIds)))
        : [];
  if (rows.length === 0) return;
  await db
    .insert(conversations)
    .values(
      rows.map((r) => ({
        orgId: r.orgId,
        kind: 'class' as const,
        classId: r.id,
        teacherId: r.teacherId,
        createdById: r.teacherId,
        createdAt: r.createdAt,
      })),
    )
    .onConflictDoNothing();
}

async function candidatesFor(ctx: MessagingContext, db: Db): Promise<Candidate[]> {
  if (ctx.kind === 'teacher') {
    await ensureClassChats({ teacherId: ctx.userId, orgId: ctx.orgId }, db);
    const [memberRows, batchRows, classRows] = await Promise.all([
      db
        .select({ conv: conversations })
        .from(conversationMembers)
        .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
        .where(
          and(
            eq(conversationMembers.userId, ctx.userId),
            eq(conversations.orgId, ctx.orgId),
            inArray(conversations.kind, ['direct', 'group']),
          ),
        ),
      db
        .select({ conv: conversations })
        .from(conversations)
        .innerJoin(
          batchTeachers,
          and(eq(batchTeachers.batchId, conversations.batchId), eq(batchTeachers.userId, ctx.userId)),
        )
        .where(and(eq(conversations.orgId, ctx.orgId), eq(conversations.kind, 'batch'))),
      db
        .select({ conv: conversations })
        .from(conversations)
        .innerJoin(classes, eq(classes.id, conversations.classId))
        .where(
          and(
            eq(conversations.orgId, ctx.orgId),
            eq(conversations.kind, 'class'),
            eq(classes.teacherId, ctx.userId),
          ),
        ),
    ]);
    return [...memberRows, ...batchRows, ...classRows].map((r) => ({ conv: r.conv, joinedAt: r.conv.createdAt }));
  }

  const orgIds = ctx.rosters.map((r) => r.orgId);
  const batchIds = ctx.rosters.flatMap((r) => r.batchIds);
  if (orgIds.length === 0) return [];
  await ensureClassChats({ batchIds }, db);
  const [memberRows, batchRows, classRows] = await Promise.all([
    db
      .select({ conv: conversations })
      .from(conversationMembers)
      .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
      .where(
        and(
          eq(conversationMembers.userId, ctx.userId),
          eq(conversationMembers.role, 'student'),
          inArray(conversations.orgId, orgIds),
          inArray(conversations.kind, ['direct', 'group']),
        ),
      ),
    batchIds.length
      ? db
          .select({ conv: conversations, joinedAt: enrollments.joinedAt })
          .from(conversations)
          .innerJoin(
            enrollments,
            and(
              eq(enrollments.batchId, conversations.batchId),
              inArray(enrollments.studentId, ctx.studentIds),
              eq(enrollments.status, 'active'),
            ),
          )
          .where(and(eq(conversations.kind, 'batch'), inArray(conversations.batchId, batchIds)))
      : Promise.resolve([]),
    batchIds.length
      ? db
          .selectDistinct({ conv: conversations })
          .from(conversations)
          .innerJoin(classBatches, eq(classBatches.classId, conversations.classId))
          .where(and(eq(conversations.kind, 'class'), inArray(classBatches.batchId, batchIds)))
      : Promise.resolve([]),
  ]);
  const out: Candidate[] = [
    ...memberRows.map((r) => ({ conv: r.conv, joinedAt: r.conv.createdAt })),
    ...batchRows.map((r) => ({ conv: r.conv, joinedAt: r.joinedAt })),
    ...classRows.map((r) => ({ conv: r.conv, joinedAt: r.conv.createdAt })),
  ];
  // Only conversations whose teacher teaches this student and has messaging + the portal on.
  const allowed = new Map<string, Promise<boolean>>();
  const ok = (teacherId: string | null, orgId: string) => {
    if (!teacherId || !ctx.teachers.some((t) => t.teacherId === teacherId && t.orgId === orgId)) {
      return Promise.resolve(false);
    }
    const key = `${teacherId}|${orgId}`;
    let p = allowed.get(key);
    if (!p) {
      p = studentFeaturesFor({ teacherId, orgId }).then((s) => s.portal && s.features.has('messaging'));
      allowed.set(key, p);
    }
    return p;
  };
  const filtered: Candidate[] = [];
  for (const c of out) if (await ok(c.conv.teacherId, c.conv.orgId)) filtered.push(c);
  return filtered;
}

function dedupeCandidates(list: Candidate[]): Candidate[] {
  const map = new Map<string, Candidate>();
  for (const c of list) {
    const prev = map.get(c.conv.id);
    if (!prev || c.joinedAt < prev.joinedAt) map.set(c.conv.id, c);
  }
  return [...map.values()];
}

/** The viewer's conversations, newest activity first, with unread counts. */
export async function listConversations(
  ctx: MessagingContext,
  { q }: { q?: string } = {},
  db: Db = getDb(),
): Promise<ConversationSummary[]> {
  if (ctx.kind === 'teacher') requireFeature(ctx, 'messaging');
  const cands = dedupeCandidates(await candidatesFor(ctx, db));
  if (cands.length === 0) return [];
  const ids = cands.map((c) => c.conv.id);
  const role: ParticipantRole = ctx.kind === 'teacher' ? 'teacher' : 'student';
  await db
    .insert(conversationMembers)
    .values(
      cands.map((c) => ({
        conversationId: c.conv.id,
        userId: ctx.userId,
        orgId: c.conv.orgId,
        role,
        joinedAt: c.joinedAt > c.conv.createdAt ? c.joinedAt : c.conv.createdAt,
      })),
    )
    .onConflictDoNothing();

  const classDates = new Map<string, Date>();
  const [members, unreadRows, lastRows, titles, orgRows, recent] = await Promise.all([
    db
      .select()
      .from(conversationMembers)
      .where(and(eq(conversationMembers.userId, ctx.userId), inArray(conversationMembers.conversationId, ids))),
    unreadByConversation(ctx.userId, ids, db),
    db
      .selectDistinctOn([messages.conversationId], {
        conversationId: messages.conversationId,
        body: messages.body,
        authorId: messages.authorId,
        authorName: users.name,
        createdAt: messages.createdAt,
        deletedAt: messages.deletedAt,
        atSeconds: messages.atSeconds,
        fileCount: sql<number>`coalesce(array_length(${messages.fileIds}, 1), 0)`,
      })
      .from(messages)
      .leftJoin(users, eq(users.id, messages.authorId))
      .where(inArray(messages.conversationId, ids))
      .orderBy(messages.conversationId, desc(messages.createdAt), desc(messages.id)),
    titlesFor(
      cands.map((c) => c.conv),
      ctx.userId,
      db,
      classDates,
    ),
    db
      .select({ id: organizations.id, name: organizations.name })
      .from(organizations)
      .where(inArray(organizations.id, [...new Set(cands.map((c) => c.conv.orgId))])),
    q?.trim()
      ? db
          .selectDistinct({ conversationId: messages.conversationId })
          .from(messages)
          .where(
            and(
              inArray(messages.conversationId, ids),
              isNull(messages.deletedAt),
              ilike(messages.body, `%${escapeLike(q.trim())}%`),
            ),
          )
      : Promise.resolve(null),
  ]);
  const memberBy = new Map(members.map((m) => [m.conversationId, m]));
  const unreadBy = new Map(unreadRows.map((u) => [u.conversationId, u.n]));
  const lastBy = new Map(lastRows.map((l) => [l.conversationId, l]));
  const orgBy = new Map(orgRows.map((o) => [o.id, o.name]));
  const bodyMatch = recent ? new Set(recent.map((r) => r.conversationId)) : null;

  const out = cands.map(({ conv }) => {
    const m = memberBy.get(conv.id);
    const last = lastBy.get(conv.id);
    const title = titles.get(conv.id) ?? 'Chat';
    let preview: string | null = null;
    if (last) {
      const who =
        last.authorId === ctx.userId ? 'You' : conv.kind === 'direct' ? '' : firstName(last.authorName ?? 'Someone');
      const text = last.deletedAt
        ? 'Message deleted'
        : `${last.atSeconds !== null ? `▶ ${clock(last.atSeconds)} ` : ''}${last.body || (last.fileCount ? 'Sent a file' : '')}`;
      preview = `${who ? `${who}: ` : ''}${text}`;
    }
    return {
      id: conv.id,
      kind: conv.kind,
      title,
      orgId: conv.orgId,
      orgName: orgBy.get(conv.orgId) ?? '',
      preview,
      lastMessageAt: (conv.lastMessageAt ?? null)?.toISOString() ?? null,
      unread: unreadBy.get(conv.id) ?? 0,
      muted: Boolean(m?.mutedAt),
      archived: Boolean(m?.archivedAt),
      announcementOnly: conv.announcementOnly,
      searchText: `${title} ${preview ?? ''}`.toLowerCase(),
      classStartsAt: classDates.get(conv.id)?.toISOString() ?? null,
      sortAt: (conv.lastMessageAt ?? (conv.kind === 'class' ? new Date(0) : conv.createdAt)).getTime(),
    };
  });
  const term = q?.trim().toLowerCase();
  return out
    .filter((c) => !term || c.title.toLowerCase().includes(term) || bodyMatch?.has(c.id))
    .sort((a, b) => b.sortAt - a.sortAt)
    .map(({ sortAt: _sortAt, ...rest }) => rest);
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

async function unreadByConversation(userId: string, ids: readonly string[], db: Db) {
  if (ids.length === 0) return [];
  return db
    .select({ conversationId: messages.conversationId, n: sql<number>`count(*)::int` })
    .from(messages)
    .innerJoin(
      conversationMembers,
      and(eq(conversationMembers.conversationId, messages.conversationId), eq(conversationMembers.userId, userId)),
    )
    .where(
      and(
        inArray(messages.conversationId, [...ids]),
        isNull(messages.deletedAt),
        or(isNull(messages.authorId), ne(messages.authorId, userId)),
        gt(messages.createdAt, sql`coalesce(${conversationMembers.lastReadAt}, ${conversationMembers.joinedAt})`),
      ),
    )
    .groupBy(messages.conversationId);
}

/** Display names of conversations from the viewer's point of view. */
async function titlesFor(
  convs: readonly ConversationRow[],
  viewerId: string,
  db: Db,
  /** Filled with the start of each class chat's class when given. */
  classDates?: Map<string, Date>,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const named = convs.filter((c) => c.name);
  for (const c of named) out.set(c.id, c.name as string);
  const people = convs.filter((c) => !c.name && (c.kind === 'direct' || c.kind === 'group')).map((c) => c.id);
  const batchIds = convs.filter((c) => !c.name && c.kind === 'batch' && c.batchId).map((c) => c.batchId as string);
  const classIds = convs
    .filter((c) => (!c.name || classDates) && c.kind === 'class' && c.classId)
    .map((c) => c.classId as string);
  const [memberRows, batchRows, classRows] = await Promise.all([
    people.length
      ? db
          .select({ conversationId: conversationMembers.conversationId, userId: users.id, name: users.name })
          .from(conversationMembers)
          .innerJoin(users, eq(users.id, conversationMembers.userId))
          .where(inArray(conversationMembers.conversationId, people))
          .orderBy(asc(conversationMembers.joinedAt))
      : Promise.resolve([]),
    batchIds.length
      ? db.select({ id: batches.id, name: batches.name }).from(batches).where(inArray(batches.id, batchIds))
      : Promise.resolve([]),
    classIds.length
      ? db
          .select({ id: classes.id, title: classes.title, startsAt: classes.startsAt })
          .from(classes)
          .where(inArray(classes.id, classIds))
      : Promise.resolve([]),
  ]);
  if (classDates) {
    for (const c of convs) {
      const k = c.kind === 'class' ? classRows.find((r) => r.id === c.classId) : undefined;
      if (k) classDates.set(c.id, k.startsAt);
    }
  }
  for (const c of convs) {
    if (out.has(c.id)) continue;
    if (c.kind === 'direct' || c.kind === 'group') {
      const others = memberRows.filter((m) => m.conversationId === c.id && m.userId !== viewerId);
      if (c.kind === 'direct') out.set(c.id, others[0]?.name ?? 'Direct chat');
      else {
        const names = others.map((o) => firstName(o.name));
        out.set(
          c.id,
          names.length ? names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3}` : '') : 'Group chat',
        );
      }
    } else if (c.kind === 'batch') out.set(c.id, batchRows.find((b) => b.id === c.batchId)?.name ?? 'Batch chat');
    else out.set(c.id, classRows.find((k) => k.id === c.classId)?.title ?? 'Class chat');
  }
  return out;
}

/** Total unread messages across the viewer's conversations (muted ones excluded). */
export async function totalUnread(ctx: MessagingContext, db: Db = getDb()): Promise<number> {
  const list = await listConversations(ctx, {}, db);
  return list.filter((c) => !c.muted && !c.archived).reduce((n, c) => n + c.unread, 0);
}

// ---------------------------------------------------------------- one conversation

export async function getConversation(
  ctx: MessagingContext,
  conversationId: string,
  db: Db = getDb(),
): Promise<ConversationDetail> {
  const { conv, role, participants } = await loadConversationFor(ctx, conversationId, db);
  await syncMembers(conv, participants, db);
  const memberRows = await db
    .select()
    .from(conversationMembers)
    .where(eq(conversationMembers.conversationId, conv.id));
  const mine = memberRows.find((m) => m.userId === ctx.userId);
  const titles = await titlesFor([conv], ctx.userId, db);
  const title = titles.get(conv.id) ?? 'Chat';
  const base = ctx.kind === 'teacher' ? '/teach' : '/learn';

  let batch: ConversationDetail['batch'] = null;
  let cls: ConversationDetail['class'] = null;
  let contact: ConversationDetail['contact'] = null;
  let subtitle = '';
  const n = participants.length;
  if (conv.kind === 'batch' && conv.batchId) {
    const [b] = await db.select({ id: batches.id, name: batches.name }).from(batches).where(eq(batches.id, conv.batchId));
    batch = b ?? null;
    subtitle = `Batch chat · ${n} people`;
  } else if (conv.kind === 'class' && conv.classId) {
    const [c] = await db
      .select({ id: classes.id, title: classes.title, startsAt: classes.startsAt })
      .from(classes)
      .where(eq(classes.id, conv.classId));
    if (c) {
      cls = { id: c.id, title: c.title, startsAt: c.startsAt.toISOString(), href: `${base}/classes/${c.id}` };
      const day = new Intl.DateTimeFormat('en-IN', {
        timeZone: ctx.timeZone,
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }).format(c.startsAt);
      subtitle = `Class chat · ${day} · ${n} people`;
    }
  } else if (conv.kind === 'direct') {
    const other = participants.find((p) => p.userId !== ctx.userId);
    if (other) {
      const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, other.userId));
      let detail = '';
      if (other.role === 'teacher') {
        const [tp] = await db
          .select({ title: teacherProfiles.title, subject: teacherProfiles.subjectLabel })
          .from(teacherProfiles)
          .where(eq(teacherProfiles.userId, other.userId));
        detail = `Teacher${tp?.subject ? ` · ${tp.subject}` : tp?.title ? ` · ${tp.title}` : ''}`;
      } else {
        const names = await studentBatchNames(conv.orgId, other.userId, db);
        detail = names.join(', ') || 'Student';
      }
      contact = { name: other.name, email: u?.email ?? '', detail };
      subtitle = detail;
    }
  } else {
    subtitle = `Group chat · ${n} people`;
  }

  const others = memberRows.filter((m) => m.userId !== ctx.userId && participants.some((p) => p.userId === m.userId));
  return {
    id: conv.id,
    kind: conv.kind,
    title,
    subtitle,
    orgId: conv.orgId,
    name: conv.name,
    role,
    canPost: canPost({ role, kind: conv.kind, announcementOnly: conv.announcementOnly }),
    announcementOnly: conv.announcementOnly,
    muted: Boolean(mine?.mutedAt),
    archived: Boolean(mine?.archivedAt),
    batch,
    class: cls,
    contact,
    members: participants
      .map((p) => ({ userId: p.userId, name: p.name, role: p.role, you: p.userId === ctx.userId }))
      .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'teacher' ? -1 : 1)),
    seenBy: others.map((m) => ({ userId: m.userId, lastReadAt: m.lastReadAt?.toISOString() ?? null })),
    canRename: role === 'teacher' && conv.kind !== 'direct',
    canManageMembers: role === 'teacher' && conv.kind === 'group',
    cards: conv.kind === 'class' && conv.classId ? await classChatCards(ctx, conv.classId) : [],
  };
}

async function studentBatchNames(orgId: string, userId: string, db: Db): Promise<string[]> {
  const rows = await db
    .select({ name: batches.name })
    .from(students)
    .innerJoin(enrollments, and(eq(enrollments.studentId, students.id), eq(enrollments.status, 'active')))
    .innerJoin(batches, eq(batches.id, enrollments.batchId))
    .where(and(eq(students.orgId, orgId), eq(students.userId, userId), isNull(batches.archivedAt)));
  return rows.map((r) => r.name);
}

/** Messages of a conversation, oldest first. `after` = only newer (polling); `before` = older page. */
export async function listMessages(
  ctx: MessagingContext,
  conversationId: string,
  { after, before, limit = 60 }: { after?: Date; before?: Date; limit?: number } = {},
  db: Db = getDb(),
): Promise<MessageView[]> {
  const { conv, role } = await loadConversationFor(ctx, conversationId, db);
  return messagesOf(conv, { viewerId: ctx.userId, role, base: ctx.kind === 'teacher' ? '/teach' : '/learn' }, { after, before, limit }, db);
}

async function messagesOf(
  conv: ConversationRow,
  viewer: { viewerId: string; role: ParticipantRole; base: string },
  { after, before, limit = 60 }: { after?: Date; before?: Date; limit?: number },
  db: Db,
): Promise<MessageView[]> {
  const rows = await db
    .select({
      id: messages.id,
      authorId: messages.authorId,
      authorName: users.name,
      authorRole: conversationMembers.role,
      body: messages.body,
      createdAt: messages.createdAt,
      deletedAt: messages.deletedAt,
      fileIds: messages.fileIds,
      momentClassId: messages.momentClassId,
      atSeconds: messages.atSeconds,
      refType: messages.refType,
      refId: messages.refId,
    })
    .from(messages)
    .leftJoin(users, eq(users.id, messages.authorId))
    .leftJoin(
      conversationMembers,
      and(eq(conversationMembers.conversationId, messages.conversationId), eq(conversationMembers.userId, messages.authorId)),
    )
    .where(
      and(
        eq(messages.conversationId, conv.id),
        after ? gt(messages.createdAt, after) : undefined,
        before ? lt(messages.createdAt, before) : undefined,
      ),
    )
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(Math.min(Math.max(limit, 1), 200));
  rows.reverse();

  const fileIds = [...new Set(rows.flatMap((r) => (r.deletedAt ? [] : r.fileIds)))];
  const classIds = [
    ...new Set(
      rows.flatMap((r) => [r.momentClassId, r.refType === 'class' ? r.refId : null]).filter((x): x is string => !!x),
    ),
  ];
  const [fileRows, classRows] = await Promise.all([
    fileIds.length
      ? db
          .select({ id: files.id, filename: files.filename, mimeType: files.mimeType, sizeBytes: files.sizeBytes })
          .from(files)
          .where(and(inArray(files.id, fileIds), eq(files.status, 'ready')))
      : Promise.resolve([]),
    classIds.length
      ? db
          .select({ id: classes.id, title: classes.title })
          .from(classes)
          .where(and(inArray(classes.id, classIds), eq(classes.orgId, conv.orgId)))
      : Promise.resolve([]),
  ]);
  const fileBy = new Map(fileRows.map((f) => [f.id, f]));
  const classBy = new Map(classRows.map((c) => [c.id, c.title]));

  return rows.map((r) => {
    const deleted = r.deletedAt !== null;
    const momentTitle = r.momentClassId ? classBy.get(r.momentClassId) : undefined;
    const refLabel = r.refType === 'class' && r.refId ? classBy.get(r.refId) : undefined;
    return {
      id: r.id,
      authorId: r.authorId,
      authorName: r.authorName ?? 'Someone',
      authorRole: r.authorRole ?? null,
      body: deleted ? '' : r.body,
      createdAt: r.createdAt.toISOString(),
      mine: r.authorId === viewer.viewerId,
      deleted,
      canDelete:
        !deleted &&
        canDeleteMessage({ viewerId: viewer.viewerId, viewerRole: viewer.role, authorId: r.authorId, kind: conv.kind }),
      attachments: deleted
        ? []
        : r.fileIds.flatMap((id) => {
            const f = fileBy.get(id);
            return f ? [{ fileId: f.id, filename: f.filename, mimeType: f.mimeType, sizeBytes: f.sizeBytes }] : [];
          }),
      moment:
        !deleted && r.momentClassId && momentTitle && r.atSeconds !== null
          ? {
              classId: r.momentClassId,
              classTitle: momentTitle,
              atSeconds: r.atSeconds,
              href: `${viewer.base}/classes/${r.momentClassId}?t=${Math.floor(r.atSeconds)}`,
            }
          : null,
      ref:
        !deleted && r.refType === 'class' && r.refId && refLabel
          ? { type: 'class', id: r.refId, label: refLabel, href: `${viewer.base}/classes/${r.refId}` }
          : null,
    };
  });
}

/** Marks a conversation read for the viewer (and clears its "new message" notifications). */
export async function markConversationRead(ctx: MessagingContext, conversationId: string, db: Db = getDb()) {
  const { conv, participants } = await loadConversationFor(ctx, conversationId, db);
  await syncMembers(conv, participants, db);
  await db
    .update(conversationMembers)
    .set({ lastReadAt: new Date() })
    .where(and(eq(conversationMembers.conversationId, conv.id), eq(conversationMembers.userId, ctx.userId)));
  await markReadByKey(ctx.userId, NEW_MESSAGE_TYPE, conv.id, db);
}

// ---------------------------------------------------------------- sending

export interface SendInput {
  conversationId: string;
  body: string;
  fileIds?: string[];
  moment?: { classId: string; atSeconds: number };
  ref?: { type: MessageRefType; id: string };
}

export async function sendMessage(ctx: MessagingContext, input: SendInput, db: Db = getDb()): Promise<MessageView> {
  const body = input.body.trim();
  const fileIds = [...new Set(input.fileIds ?? [])];
  if (!body && fileIds.length === 0) throw validation({ body: ['Write a message or attach a file.'] });
  if (body.length > MESSAGE_MAX_LENGTH) {
    throw validation({ body: [`Keep messages under ${MESSAGE_MAX_LENGTH} characters.`] });
  }
  if (fileIds.length > MAX_ATTACHMENTS) throw validation({ fileIds: [`Attach up to ${MAX_ATTACHMENTS} files.`] });

  const { conv, role, participants } = await loadConversationFor(ctx, input.conversationId, db);
  if (!canPost({ role, kind: conv.kind, announcementOnly: conv.announcementOnly })) {
    throw forbidden('Only teachers can post in this batch chat.');
  }

  const windowStart = new Date(Date.now() - SEND_RATE_LIMIT.windowSec * 1000);
  const [recent] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(messages)
    .where(and(eq(messages.authorId, ctx.userId), gte(messages.createdAt, windowStart)));
  if (isRateLimited(recent?.n ?? 0)) throw rateLimited(SEND_RATE_LIMIT.windowSec);

  if (fileIds.length) {
    const ok = await db
      .select({ id: files.id })
      .from(files)
      .where(
        and(
          inArray(files.id, fileIds),
          eq(files.ownerId, ctx.userId),
          eq(files.orgId, conv.orgId),
          eq(files.status, 'ready'),
          eq(files.feature, 'messaging'),
        ),
      );
    if (ok.length !== fileIds.length) throw validation({ fileIds: ['One of the files is missing or still uploading.'] });
  }
  if (input.moment || input.ref?.type === 'class') {
    const classId = input.moment?.classId ?? input.ref?.id ?? '';
    const [c] = await db
      .select({ id: classes.id })
      .from(classes)
      .where(and(eq(classes.id, classId), eq(classes.orgId, conv.orgId)));
    if (!c) throw validation({ ref: ['That class is no longer available.'] });
  }

  const now = new Date();
  const id = await withTransaction(async (tx) => {
    await syncMembers(conv, participants, tx);
    const [row] = await tx
      .insert(messages)
      .values({
        orgId: conv.orgId,
        conversationId: conv.id,
        authorId: ctx.userId,
        body,
        fileIds,
        momentClassId: input.moment?.classId ?? null,
        atSeconds: input.moment?.atSeconds ?? null,
        refType: input.ref?.type ?? null,
        refId: input.ref?.id ?? null,
        createdAt: now,
      })
      .returning({ id: messages.id });
    await tx.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, conv.id));
    // Posting reads the chat for the author and brings an archived chat back for everyone.
    await tx
      .update(conversationMembers)
      .set({ lastReadAt: now })
      .where(and(eq(conversationMembers.conversationId, conv.id), eq(conversationMembers.userId, ctx.userId)));
    await tx
      .update(conversationMembers)
      .set({ archivedAt: null })
      .where(eq(conversationMembers.conversationId, conv.id));
    return row?.id as string;
  }, db);

  // Notify after the response so sending stays fast (notifications and emails don't block the sender).
  after(() =>
    notifyRecipients(ctx, conv, participants, body || 'Sent a file', id, db).catch((error: unknown) =>
      logger.warn({ err: error, conversationId: conv.id }, 'messaging: notify failed'),
    ),
  );
  await track(
    ctx.kind === 'teacher' ? ctx : { kind: 'student', userId: ctx.userId },
    'messaging.sent',
    { kind: conv.kind, files: fileIds.length },
    { orgId: conv.orgId, teacherId: conv.teacherId },
  );
  const [view] = await messagesOf(
    conv,
    { viewerId: ctx.userId, role, base: ctx.kind === 'teacher' ? '/teach' : '/learn' },
    { after: new Date(now.getTime() - 1), limit: 20 },
    db,
  ).then((list) => list.filter((m) => m.id === id));
  if (!view) throw notFound('Message');
  return view;
}

async function notifyRecipients(
  ctx: MessagingContext,
  conv: ConversationRow,
  participants: readonly Participant[],
  text: string,
  messageId: string,
  db: Db,
) {
  if (!conv.teacherId) return;
  const author = ctx.viewer.name;
  const titles = await titlesFor([conv], '', db);
  const where = conv.kind === 'direct' ? '' : ` in ${titles.get(conv.id) ?? 'a chat'}`;
  const title = `New message from ${author}${where}`;
  const body = `${firstName(author)}: “${text.length > 140 ? `${text.slice(0, 137)}…` : text}”`;
  const recipients = participants.filter((p) => p.userId !== ctx.userId);
  const muted = new Set(
    (
      await db
        .select({ userId: conversationMembers.userId })
        .from(conversationMembers)
        .where(and(eq(conversationMembers.conversationId, conv.id), sql`${conversationMembers.mutedAt} is not null`))
    ).map((m) => m.userId),
  );
  const teachers = recipients.filter((p) => p.role === 'teacher' && !muted.has(p.userId));
  const studentsList = recipients.filter((p) => p.role === 'student' && !muted.has(p.userId));
  for (const t of teachers) {
    await notifyUsers({
      feature: 'messaging',
      type: NEW_MESSAGE_TYPE,
      orgId: conv.orgId,
      teacherId: t.userId,
      audience: 'teacher',
      userIds: [t.userId],
      title,
      body,
      href: `/teach/messages?c=${conv.id}`,
      data: { conversationId: conv.id },
      dedupeKey: conv.id,
      db,
    });
  }
  if (studentsList.length) {
    await deliverToStudents({
      feature: 'messaging',
      type: NEW_MESSAGE_TYPE,
      orgId: conv.orgId,
      teacherId: conv.teacherId,
      userIds: studentsList.map((s) => s.userId),
      title,
      body,
      href: `/learn/messages?c=${conv.id}`,
      emailBody: `${author} wrote: “${text}”. Reply to your teacher in class or by email.`,
      data: { conversationId: conv.id },
      dedupeKey: conv.id,
      // One email per message (the in-app notification is one per conversation).
      emailKey: messageId,
      db,
    });
  }
}

export async function deleteMessage(ctx: MessagingContext, messageId: string, db: Db = getDb()): Promise<void> {
  const [msg] = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
  if (!msg) throw notFound('Message');
  const { conv, role } = await loadConversationFor(ctx, msg.conversationId, db);
  if (msg.deletedAt) return;
  if (!canDeleteMessage({ viewerId: ctx.userId, viewerRole: role, authorId: msg.authorId, kind: conv.kind })) {
    throw forbidden('You can only delete your own messages.');
  }
  await db
    .update(messages)
    .set({ deletedAt: new Date(), deletedById: ctx.userId, body: '', fileIds: [] })
    .where(eq(messages.id, msg.id));
  await track(
    ctx.kind === 'teacher' ? ctx : { kind: 'student', userId: ctx.userId },
    'messaging.deleted',
    { moderation: msg.authorId !== ctx.userId },
    { orgId: conv.orgId, teacherId: conv.teacherId },
  );
}

// ---------------------------------------------------------------- settings

export async function setMemberFlags(
  ctx: MessagingContext,
  conversationId: string,
  flags: { muted?: boolean; archived?: boolean },
  db: Db = getDb(),
) {
  const { conv, participants } = await loadConversationFor(ctx, conversationId, db);
  await syncMembers(conv, participants, db);
  await db
    .update(conversationMembers)
    .set({
      ...(flags.muted === undefined ? {} : { mutedAt: flags.muted ? new Date() : null }),
      ...(flags.archived === undefined ? {} : { archivedAt: flags.archived ? new Date() : null }),
    })
    .where(and(eq(conversationMembers.conversationId, conv.id), eq(conversationMembers.userId, ctx.userId)));
}

async function loadAsTeacher(ctx: MessagingContext, conversationId: string, db: Db) {
  const loaded = await loadConversationFor(ctx, conversationId, db);
  if (loaded.role !== 'teacher' || ctx.kind !== 'teacher') throw forbidden('Only teachers can change this chat.');
  return { ...loaded, ctx };
}

export async function renameConversation(ctx: MessagingContext, conversationId: string, name: string, db: Db = getDb()) {
  const { conv } = await loadAsTeacher(ctx, conversationId, db);
  if (conv.kind === 'direct') throw forbidden("Direct chats can't be renamed.");
  await db
    .update(conversations)
    .set({ name: name.trim() || null })
    .where(eq(conversations.id, conv.id));
}

export async function setAnnouncementOnly(ctx: MessagingContext, conversationId: string, on: boolean, db: Db = getDb()) {
  const { conv } = await loadAsTeacher(ctx, conversationId, db);
  if (conv.kind !== 'batch') throw validation({ announcementOnly: ['Only batch chats can be announcement-only.'] });
  await db.update(conversations).set({ announcementOnly: on }).where(eq(conversations.id, conv.id));
}

export async function addGroupMembers(ctx: MessagingContext, conversationId: string, studentIds: string[], db: Db = getDb()) {
  const { conv, ctx: t } = await loadAsTeacher(ctx, conversationId, db);
  if (conv.kind !== 'group') throw validation({ studentIds: ['People can only be added to group chats.'] });
  const people = await taughtStudents(t.userId, t.orgId, studentIds, db);
  if (people.length === 0) throw validation({ studentIds: ['Pick students who have joined your batches.'] });
  await db
    .insert(conversationMembers)
    .values(people.map((p) => ({ conversationId: conv.id, userId: p.userId, orgId: conv.orgId, role: 'student' as const })))
    .onConflictDoNothing();
  return people.length;
}

export async function removeGroupMember(ctx: MessagingContext, conversationId: string, userId: string, db: Db = getDb()) {
  const { conv } = await loadAsTeacher(ctx, conversationId, db);
  if (conv.kind !== 'group') throw validation({ userId: ['People can only be removed from group chats.'] });
  if (userId === ctx.userId) throw validation({ userId: ["You can't remove yourself."] });
  await db
    .delete(conversationMembers)
    .where(and(eq(conversationMembers.conversationId, conv.id), eq(conversationMembers.userId, userId)));
}

// ---------------------------------------------------------------- starting chats

/** Students the teacher teaches (active enrollment in one of their batches) who have an account. */
async function taughtStudents(teacherId: string, orgId: string, studentIds: readonly string[], db: Db) {
  if (studentIds.length === 0) return [];
  const rows = await db
    .selectDistinct({ studentId: students.id, userId: students.userId, name: students.name })
    .from(students)
    .innerJoin(enrollments, and(eq(enrollments.studentId, students.id), eq(enrollments.status, 'active')))
    .innerJoin(batchTeachers, and(eq(batchTeachers.batchId, enrollments.batchId), eq(batchTeachers.userId, teacherId)))
    .where(and(inArray(students.id, [...studentIds]), eq(students.orgId, orgId), isNull(students.archivedAt)));
  return rows.filter((r): r is { studentId: string; userId: string; name: string } => r.userId !== null);
}

async function findOrCreateDirect(
  orgId: string,
  teacherId: string,
  studentUserId: string,
  createdById: string,
  db: Db,
): Promise<string> {
  const directKey = directKeyFor(teacherId, studentUserId);
  const [existing] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.orgId, orgId), eq(conversations.directKey, directKey)))
    .limit(1);
  if (existing) return existing.id;
  return withTransaction(async (tx) => {
    const [conv] = await tx
      .insert(conversations)
      .values({ orgId, kind: 'direct', directKey, teacherId, createdById })
      .onConflictDoNothing()
      .returning({ id: conversations.id });
    if (!conv) {
      const [again] = await tx
        .select({ id: conversations.id })
        .from(conversations)
        .where(and(eq(conversations.orgId, orgId), eq(conversations.directKey, directKey)));
      if (!again) throw conflict('Could not open the chat. Try again.');
      return again.id;
    }
    await tx.insert(conversationMembers).values([
      { conversationId: conv.id, userId: teacherId, orgId, role: 'teacher' },
      { conversationId: conv.id, userId: studentUserId, orgId, role: 'student' },
    ]);
    return conv.id;
  }, db);
}

/** Teacher → one student (direct) or several (group). Reuses an existing direct chat. */
export async function startChatWithStudents(
  ctx: MessagingContext,
  input: { studentIds: string[]; name?: string },
  db: Db = getDb(),
): Promise<{ conversationId: string; created: boolean; kind: 'direct' | 'group' }> {
  if (ctx.kind !== 'teacher') throw forbidden();
  requireFeature(ctx, 'messaging');
  const people = await taughtStudents(ctx.userId, ctx.orgId, [...new Set(input.studentIds)], db);
  if (people.length !== new Set(input.studentIds).size) {
    throw validation({
      studentIds: ["Some students haven't joined yet or aren't in your batches. Invite them first."],
    });
  }
  const [first] = people;
  if (people.length === 1 && first) {
    const id = await findOrCreateDirect(ctx.orgId, ctx.userId, first.userId, ctx.userId, db);
    return { conversationId: id, created: false, kind: 'direct' };
  }
  const id = await withTransaction(async (tx) => {
    const [conv] = await tx
      .insert(conversations)
      .values({
        orgId: ctx.orgId,
        kind: 'group',
        name: input.name?.trim() || null,
        teacherId: ctx.userId,
        createdById: ctx.userId,
      })
      .returning({ id: conversations.id });
    const cid = conv?.id as string;
    await tx.insert(conversationMembers).values([
      { conversationId: cid, userId: ctx.userId, orgId: ctx.orgId, role: 'teacher' as const },
      ...people.map((p) => ({ conversationId: cid, userId: p.userId, orgId: ctx.orgId, role: 'student' as const })),
    ]);
    return cid;
  }, db);
  await track(ctx, 'messaging.group_created', { size: people.length });
  return { conversationId: id, created: true, kind: 'group' };
}

/** Teacher → the chat of a batch they teach (one per batch and teacher). */
export async function openBatchChat(ctx: MessagingContext, batchId: string, db: Db = getDb()) {
  if (ctx.kind !== 'teacher') throw forbidden();
  requireFeature(ctx, 'messaging');
  const [bt] = await db
    .select({ batchId: batchTeachers.batchId })
    .from(batchTeachers)
    .innerJoin(batches, eq(batches.id, batchTeachers.batchId))
    .where(
      and(
        eq(batchTeachers.batchId, batchId),
        eq(batchTeachers.userId, ctx.userId),
        eq(batches.orgId, ctx.orgId),
        isNull(batches.archivedAt),
      ),
    )
    .limit(1);
  if (!bt) throw notFound('Batch');
  const [existing] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.kind, 'batch'), eq(conversations.batchId, batchId), eq(conversations.teacherId, ctx.userId)))
    .limit(1);
  if (existing) return { conversationId: existing.id, created: false };
  const [conv] = await db
    .insert(conversations)
    .values({ orgId: ctx.orgId, kind: 'batch', batchId, teacherId: ctx.userId, createdById: ctx.userId })
    .onConflictDoNothing()
    .returning({ id: conversations.id });
  if (conv) return { conversationId: conv.id, created: true };
  const [again] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.kind, 'batch'), eq(conversations.batchId, batchId), eq(conversations.teacherId, ctx.userId)));
  if (!again) throw conflict('Could not open the batch chat. Try again.');
  return { conversationId: again.id, created: false };
}

/** Teacher → the chat of a class they host (one per class). */
export async function openClassChat(ctx: MessagingContext, classId: string, db: Db = getDb()) {
  if (ctx.kind !== 'teacher') throw forbidden();
  requireFeature(ctx, 'messaging');
  const [cls] = await db
    .select({ id: classes.id })
    .from(classes)
    .where(and(eq(classes.id, classId), eq(classes.orgId, ctx.orgId), eq(classes.teacherId, ctx.userId)))
    .limit(1);
  if (!cls) throw notFound('Class');
  const [existing] = await db.select({ id: conversations.id }).from(conversations).where(eq(conversations.classId, classId));
  if (existing) return { conversationId: existing.id, created: false };
  const [conv] = await db
    .insert(conversations)
    .values({ orgId: ctx.orgId, kind: 'class', classId, teacherId: ctx.userId, createdById: ctx.userId })
    .onConflictDoNothing()
    .returning({ id: conversations.id });
  if (conv) return { conversationId: conv.id, created: true };
  const [again] = await db.select({ id: conversations.id }).from(conversations).where(eq(conversations.classId, classId));
  if (!again) throw conflict('Could not open the class chat. Try again.');
  return { conversationId: again.id, created: false };
}

/** Student → one of their teachers (direct). Students can't open chats with other students. */
export async function messageTeacher(
  ctx: MessagingContext,
  input: { teacherId: string; orgId: string },
  db: Db = getDb(),
) {
  if (ctx.kind !== 'student') throw forbidden();
  if (!ctx.teachers.some((t) => t.teacherId === input.teacherId && t.orgId === input.orgId)) throw notFound('Teacher');
  await assertConversationFeature(ctx, {
    teacherId: input.teacherId,
    orgId: input.orgId,
  } as ConversationRow);
  const id = await findOrCreateDirect(input.orgId, input.teacherId, ctx.userId, ctx.userId, db);
  return { conversationId: id };
}

// ---------------------------------------------------------------- pickers for "New message"

export interface PickableStudent {
  studentId: string;
  name: string;
  batches: string[];
  joined: boolean;
}

export async function newMessageOptions(ctx: MessagingContext, db: Db = getDb()) {
  if (ctx.kind === 'teacher') {
    requireFeature(ctx, 'messaging');
    const studentRows = await db
      .select({
        studentId: students.id,
        name: students.name,
        userId: students.userId,
        batch: batches.name,
      })
      .from(students)
      .innerJoin(enrollments, and(eq(enrollments.studentId, students.id), eq(enrollments.status, 'active')))
      .innerJoin(batches, and(eq(batches.id, enrollments.batchId), isNull(batches.archivedAt)))
      .innerJoin(batchTeachers, and(eq(batchTeachers.batchId, batches.id), eq(batchTeachers.userId, ctx.userId)))
      .where(and(eq(students.orgId, ctx.orgId), isNull(students.archivedAt)))
      .orderBy(asc(students.name));
    const byStudent = new Map<string, PickableStudent>();
    for (const r of studentRows) {
      const s = byStudent.get(r.studentId) ?? { studentId: r.studentId, name: r.name, batches: [], joined: r.userId !== null };
      if (!s.batches.includes(r.batch)) s.batches.push(r.batch);
      byStudent.set(r.studentId, s);
    }
    const batchRows = await db
      .select({
        id: batches.id,
        name: batches.name,
        students: sql<number>`(select count(*)::int from ${enrollments} e where e.batch_id = ${batches.id} and e.status = 'active')`,
        chatId: conversations.id,
      })
      .from(batches)
      .innerJoin(batchTeachers, and(eq(batchTeachers.batchId, batches.id), eq(batchTeachers.userId, ctx.userId)))
      .leftJoin(
        conversations,
        and(eq(conversations.batchId, batches.id), eq(conversations.kind, 'batch'), eq(conversations.teacherId, ctx.userId)),
      )
      .where(and(eq(batches.orgId, ctx.orgId), isNull(batches.archivedAt)))
      .orderBy(asc(batches.name));
    const since = new Date(Date.now() - 30 * 86_400_000);
    const classRows = await db
      .select({
        id: classes.id,
        title: classes.title,
        startsAt: classes.startsAt,
        status: classes.status,
        students: sql<number>`(select count(distinct e.student_id)::int from ${classBatches} cb join ${enrollments} e on e.batch_id = cb.batch_id and e.status = 'active' where cb.class_id = ${classes.id})`,
      })
      .from(classes)
      .where(
        and(
          eq(classes.orgId, ctx.orgId),
          eq(classes.teacherId, ctx.userId),
          ne(classes.status, 'cancelled'),
          gte(classes.startsAt, since),
        ),
      )
      .orderBy(desc(classes.startsAt))
      .limit(30);
    return {
      kind: 'teacher' as const,
      students: [...byStudent.values()],
      batches: batchRows.map((b) => ({ id: b.id, name: b.name, students: b.students, chatExists: b.chatId !== null })),
      classes: classRows.map((c) => ({
        id: c.id,
        title: c.title,
        startsAt: c.startsAt.toISOString(),
        upcoming: c.status === 'scheduled',
        students: c.students,
      })),
    };
  }
  const teachers: { teacherId: string; orgId: string; name: string; detail: string }[] = [];
  for (const t of ctx.teachers) {
    const side = await studentFeaturesFor(t);
    if (!side.portal || !side.features.has('messaging')) continue;
    const [u] = await db
      .select({ name: users.name, subject: teacherProfiles.subjectLabel, org: organizations.name })
      .from(users)
      .leftJoin(teacherProfiles, eq(teacherProfiles.userId, users.id))
      .innerJoin(organizations, eq(organizations.id, t.orgId))
      .where(eq(users.id, t.teacherId));
    if (u) teachers.push({ ...t, name: u.name, detail: [u.subject, u.org].filter(Boolean).join(' · ') || 'Teacher' });
  }
  return { kind: 'student' as const, teachers: teachers.sort((a, b) => a.name.localeCompare(b.name)) };
}

export type NewMessageOptions = Awaited<ReturnType<typeof newMessageOptions>>;

// ---------------------------------------------------------------- dashboard

/**
 * "Waiting for your reply": the teacher's chats in this workspace whose newest message is from a student
 * (archived chats excluded).
 */
export async function waitingForReply(
  teacher: { userId: string; orgId: string },
  db: Db = getDb(),
): Promise<{ count: number; oldest: Date | null; conversationIds: string[] }> {
  const ids = await db
    .select({ id: conversations.id })
    .from(conversations)
    .leftJoin(
      conversationMembers,
      and(eq(conversationMembers.conversationId, conversations.id), eq(conversationMembers.userId, teacher.userId)),
    )
    .leftJoin(batchTeachers, and(eq(batchTeachers.batchId, conversations.batchId), eq(batchTeachers.userId, teacher.userId)))
    .leftJoin(classes, eq(classes.id, conversations.classId))
    .where(
      and(
        eq(conversations.orgId, teacher.orgId),
        isNull(conversationMembers.archivedAt),
        or(
          and(inArray(conversations.kind, ['direct', 'group']), sql`${conversationMembers.userId} is not null`),
          and(eq(conversations.kind, 'batch'), sql`${batchTeachers.userId} is not null`),
          and(eq(conversations.kind, 'class'), eq(classes.teacherId, teacher.userId)),
        ),
      ),
    );
  const convIds = [...new Set(ids.map((r) => r.id))];
  if (convIds.length === 0) return { count: 0, oldest: null, conversationIds: [] };
  const last = await db
    .selectDistinctOn([messages.conversationId], {
      conversationId: messages.conversationId,
      authorId: messages.authorId,
      createdAt: messages.createdAt,
      role: conversationMembers.role,
    })
    .from(messages)
    .leftJoin(
      conversationMembers,
      and(eq(conversationMembers.conversationId, messages.conversationId), eq(conversationMembers.userId, messages.authorId)),
    )
    .where(and(inArray(messages.conversationId, convIds), isNull(messages.deletedAt)))
    .orderBy(messages.conversationId, desc(messages.createdAt), desc(messages.id));
  const waiting = last.filter((l) => l.role === 'student');
  const oldest = waiting.reduce<Date | null>((o, l) => (!o || l.createdAt < o ? l.createdAt : o), null);
  return { count: waiting.length, oldest, conversationIds: waiting.map((w) => w.conversationId) };
}

/** Participants of a conversation (for file access checks). */
export async function isParticipant(conversationId: string, userId: string, db: Db = getDb()): Promise<boolean> {
  const [conv] = await db.select().from(conversations).where(eq(conversations.id, conversationId)).limit(1);
  if (!conv) return false;
  return (await participantsOf(conv, db)).some((p) => p.userId === userId);
}
