import 'server-only';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { classes, recordings } from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { requireFeature } from '@/lib/features/engine';

export const PAGE_SIZE = 30;

/** One recording on the Recordings page. */
export interface RecordingListItem {
  id: string;
  orgId: string;
  classId: string;
  title: string;
  at: string;
  durationSec: number | null;
  status: typeof recordings.$inferSelect.status;
  transcript: typeof recordings.$inferSelect.transcriptStatus;
  problem: string | null;
  /** The desktop app can turn it into text (the video is in the teacher's Drive or was uploaded). */
  onDevice: boolean;
}

/** The teacher's recordings in this workspace, newest first. */
export async function listRecordings(ctx: TeacherContext, page: number) {
  requireFeature(ctx, 'recording');
  const mine = and(
    eq(recordings.orgId, ctx.orgId),
    eq(classes.teacherId, ctx.userId),
    ne(recordings.status, 'deleted'),
    ne(recordings.status, 'pending'), // a bot that hasn't joined yet: that is a class, not a recording
  );
  const when = sql<Date>`coalesce(${recordings.startedAt}, ${recordings.createdAt})`.mapWith(recordings.createdAt);
  const db = getDb();
  const [rows, [count]] = await Promise.all([
    db
      .select({ rec: recordings, title: classes.title, when })
      .from(recordings)
      .innerJoin(classes, eq(classes.id, recordings.classId))
      .where(mine)
      .orderBy(desc(when), desc(recordings.id))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(recordings)
      .innerJoin(classes, eq(classes.id, recordings.classId))
      .where(mine),
  ]);
  const items = rows.map(({ rec, title, when }): RecordingListItem => ({
    id: rec.id,
    orgId: rec.orgId,
    classId: rec.classId,
    title,
    at: when.toISOString(),
    durationSec: rec.durationSec,
    status: rec.status,
    transcript: rec.transcriptStatus,
    problem: rec.status === 'failed' ? (rec.failureMessage ?? 'This class wasn’t recorded.') : null,
    onDevice:
      rec.status === 'done' &&
      rec.transcriptStatus === 'pending' &&
      (rec.source === 'extension' || rec.source === 'upload') &&
      ((!!rec.driveFileId && rec.driveOwnerId === ctx.userId) || !!rec.mediaFileId),
  }));
  return { items, pages: Math.max(1, Math.ceil((count?.n ?? 0) / PAGE_SIZE)) };
}
