import 'server-only';
import { and, desc, eq, inArray, isNull, lte, or, type SQL } from 'drizzle-orm';
import { classes, contentItems, contentProgress, contentShares, files, topics, users } from '@/db/schema';
import type { StudentContext } from '@/lib/context';
import { getDb, type Db } from '@/lib/db';
import { conflict, notFound } from '@/lib/errors';
import { studentFeaturesFor } from '@/lib/features';
import type { FeatureKey } from '@/lib/features/keys';
import { track } from '@/lib/usage';
import type { ContentItemRow } from './items';

/**
 * What a student can see: items shared with one of their batches or with them directly, not revoked, already open,
 * ready (not draft or archived), from a teacher who teaches them and has the feature's student side on (quizzes also
 * need `quizzes`). Everything else is NOT_FOUND / FEATURE_DISABLED.
 */

export interface StudentShare {
  id: string;
  opensAt: Date | null;
  dueAt: Date | null;
  message: string | null;
  classId: string | null;
}

export interface StudentItem {
  item: ContentItemRow;
  share: StudentShare;
  /** Roster id of the viewer in the item's workspace. */
  studentId: string;
  teacherName: string;
  /** Student-side features of the item's teacher (difficulty, quizzes…). */
  features: ReadonlySet<FeatureKey>;
}

type FeatureCache = Map<string, Promise<{ features: ReadonlySet<FeatureKey> }>>;

function ownerFeatures(cache: FeatureCache, teacherId: string, orgId: string) {
  const key = `${teacherId}|${orgId}`;
  let p = cache.get(key);
  if (!p) {
    p = studentFeaturesFor({ teacherId, orgId });
    cache.set(key, p);
  }
  return p;
}

/** Picks the most generous share when several reach the student (no close date beats any, later beats earlier). */
function better(a: StudentShare, b: StudentShare): StudentShare {
  if (!a.dueAt) return a;
  if (!b.dueAt) return b;
  return a.dueAt >= b.dueAt ? a : b;
}

export async function loadStudentItems(
  ctx: StudentContext,
  options: { itemId?: string; kind?: 'quiz' | 'content' | 'all' } = {},
  db: Db = getDb(),
): Promise<StudentItem[]> {
  const now = new Date();
  const out = new Map<string, StudentItem>();
  const cache: FeatureCache = new Map();
  for (const roster of ctx.rosters) {
    const audience: SQL[] = [eq(contentShares.studentId, roster.studentId)];
    if (roster.batchIds.length) audience.push(inArray(contentShares.batchId, roster.batchIds));
    const conds: (SQL | undefined)[] = [
      eq(contentShares.orgId, roster.orgId),
      isNull(contentShares.revokedAt),
      or(isNull(contentShares.opensAt), lte(contentShares.opensAt, now)),
      or(...audience),
      eq(contentItems.status, 'ready'),
    ];
    if (options.itemId) conds.push(eq(contentItems.id, options.itemId));
    if (options.kind === 'quiz') conds.push(eq(contentItems.type, 'quiz'));
    const rows = await db
      .select({
        item: contentItems,
        share: {
          id: contentShares.id,
          opensAt: contentShares.opensAt,
          dueAt: contentShares.dueAt,
          message: contentShares.message,
          classId: contentShares.classId,
        },
        teacherName: users.name,
      })
      .from(contentShares)
      .innerJoin(contentItems, eq(contentItems.id, contentShares.contentItemId))
      .innerJoin(users, eq(users.id, contentItems.ownerId))
      .where(and(...conds))
      .orderBy(desc(contentShares.createdAt));
    for (const r of rows) {
      if (options.kind === 'content' && r.item.type === 'quiz') continue;
      if (!ctx.teachers.some((t) => t.teacherId === r.item.ownerId && t.orgId === r.item.orgId)) continue;
      const { features } = await ownerFeatures(cache, r.item.ownerId, r.item.orgId);
      if (!features.has('content_library')) continue;
      if (r.item.type === 'quiz' && !features.has('quizzes')) continue;
      const prev = out.get(r.item.id);
      out.set(r.item.id, {
        item: r.item,
        share: prev ? better(prev.share, r.share) : r.share,
        studentId: roster.studentId,
        teacherName: r.teacherName,
        features,
      });
    }
  }
  return [...out.values()];
}

/** One item for the student (NOT_FOUND unless shared with them and visible). Records that they opened it. */
export async function getStudentItem(
  ctx: StudentContext,
  itemId: string,
  options: { markOpened?: boolean; db?: Db } = {},
): Promise<
  StudentItem & {
    progress: 'opened' | 'done' | null;
    topicNames: string[];
    classTitle: string | null;
    fileName: string | null;
  }
> {
  const db = options.db ?? getDb();
  const [found] = await loadStudentItems(ctx, { itemId }, db);
  if (!found) {
    // Distinguish "feature off" from "not shared" only when the item exists for this student's teachers.
    throw notFound('Content');
  }
  if (options.markOpened !== false) await recordProgress(ctx, found, 'opened', db);
  const [progress] = await db
    .select({ status: contentProgress.status })
    .from(contentProgress)
    .where(
      and(
        eq(contentProgress.orgId, found.item.orgId),
        eq(contentProgress.contentItemId, found.item.id),
        eq(contentProgress.studentId, found.studentId),
      ),
    )
    .limit(1);
  const topicRows =
    found.item.topicIds.length && found.features.has('syllabus')
      ? await db
          .select({ id: topics.id, name: topics.name })
          .from(topics)
          .where(and(eq(topics.orgId, found.item.orgId), inArray(topics.id, found.item.topicIds)))
      : [];
  const classId = found.share.classId ?? found.item.classId;
  const [cls] = classId
    ? await db
        .select({ title: classes.title })
        .from(classes)
        .where(and(eq(classes.orgId, found.item.orgId), eq(classes.id, classId)))
        .limit(1)
    : [];
  const [file] = found.item.fileId
    ? await db
        .select({ filename: files.filename })
        .from(files)
        .where(and(eq(files.orgId, found.item.orgId), eq(files.id, found.item.fileId)))
        .limit(1)
    : [];
  return {
    ...found,
    progress: progress?.status ?? null,
    topicNames: found.item.topicIds.flatMap((id) => topicRows.find((t) => t.id === id)?.name ?? []),
    classTitle: cls?.title ?? null,
    fileName: file?.filename ?? null,
  };
}

async function recordProgress(ctx: StudentContext, found: StudentItem, status: 'opened' | 'done', db: Db) {
  const now = new Date();
  await db
    .insert(contentProgress)
    .values({
      orgId: found.item.orgId,
      contentItemId: found.item.id,
      studentId: found.studentId,
      status,
      openedAt: now,
      doneAt: status === 'done' ? now : null,
    })
    .onConflictDoUpdate({
      target: [contentProgress.contentItemId, contentProgress.studentId],
      set: status === 'done' ? { status: 'done', doneAt: now } : { updatedAt: now },
    });
  if (status === 'done') {
    await track(
      ctx,
      'content_library.completed',
      { type: found.item.type },
      {
        orgId: found.item.orgId,
        teacherId: found.item.ownerId,
      },
    );
  }
}

/** Marks a shared item done (or just opened). Quizzes are finished by taking them, not here. */
export async function setStudentProgress(
  ctx: StudentContext,
  itemId: string,
  status: 'opened' | 'done',
): Promise<void> {
  const db = getDb();
  const [found] = await loadStudentItems(ctx, { itemId }, db);
  if (!found) throw notFound('Content');
  if (found.item.type === 'quiz') throw conflict('Quizzes are finished by taking them.');
  await recordProgress(ctx, found, status, db);
}

export interface StudentContentRow {
  id: string;
  /** The (teacher, workspace) that owns the item — for per-teacher scoping (e.g. the student portal). */
  teacherId: string;
  orgId: string;
  type: ContentItemRow['type'];
  title: string;
  teacherName: string;
  difficulty: string | null;
  showDifficulty: boolean;
  dueAt: Date | null;
  message: string | null;
  progress: 'opened' | 'done' | null;
  sharedAt: Date;
}

/** The student's shared content (quizzes excluded; they have their own list). */
export async function listStudentContent(ctx: StudentContext): Promise<StudentContentRow[]> {
  const db = getDb();
  const items = await loadStudentItems(ctx, { kind: 'content' }, db);
  if (items.length === 0) return [];
  const progress = await db
    .select({
      itemId: contentProgress.contentItemId,
      studentId: contentProgress.studentId,
      status: contentProgress.status,
    })
    .from(contentProgress)
    .where(
      and(
        inArray(
          contentProgress.contentItemId,
          items.map((i) => i.item.id),
        ),
        inArray(contentProgress.studentId, ctx.studentIds),
      ),
    );
  return items
    .map((s) => ({
      id: s.item.id,
      teacherId: s.item.ownerId,
      orgId: s.item.orgId,
      type: s.item.type,
      title: s.item.title,
      teacherName: s.teacherName,
      difficulty: s.item.difficulty,
      showDifficulty: s.features.has('difficulty'),
      dueAt: s.share.dueAt,
      message: s.share.message,
      progress: progress.find((p) => p.itemId === s.item.id && p.studentId === s.studentId)?.status ?? null,
      sharedAt: s.item.updatedAt,
    }))
    .sort((a, b) => b.sharedAt.getTime() - a.sharedAt.getTime());
}
