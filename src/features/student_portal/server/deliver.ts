import 'server-only';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { students, users } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { studentFeaturesFor } from '@/lib/features/engine';
import type { FeatureKey } from '@/lib/features/keys';
import { enqueue, sendEmailJob } from '@/lib/jobs';
import { actionLabelOf, notifyUsers } from '@/features/notifications';

export interface DeliverToStudentsInput {
  feature: FeatureKey;
  type: string;
  orgId: string;
  /** The teacher who owns the item (their features decide delivery). */
  teacherId: string;
  /** Roster ids (`students.id`) in `orgId` — students without an account are reached by email. */
  studentIds?: readonly string[];
  /** Or user ids of students who have accounts. */
  userIds?: readonly string[];
  title: string;
  body?: string;
  /** In-app path under /learn. */
  href?: string;
  /**
   * What the email says when the student can't open the portal (student portal off, or no account yet). Put the
   * content itself here (the summary text, the assignment brief) because the link may not work for them.
   */
  emailBody?: string;
  /** A link that works without the portal (e.g. a public share link). Omitted from portal-off emails otherwise. */
  emailUrl?: string;
  data?: Record<string, unknown>;
  /** In-app dedupe (one unread notification per key) and, without `emailKey`, the email idempotency key. */
  dedupeKey?: string;
  /** What makes an email unique when `dedupeKey` groups several sends (e.g. one per message in a conversation). */
  emailKey?: string;
  /**
   * Email students who can't get it in the portal (portal off, or no account yet). Default true; false for nudges
   * that only make sense in the app (e.g. "starts in 15 minutes").
   */
  emailFallback?: boolean;
  db?: Db;
}

export interface DeliverToStudentsResult {
  mode: 'portal' | 'email_only' | 'suppressed';
  inApp: number;
  emailed: number;
}

/**
 * The one way features reach students. When the teacher has `student_portal` on, students with an account get an
 * in-app notification (+ email per their preferences) and students without an account get an email. When the
 * teacher has `student_portal` off, every student gets an email instead (the content goes in the email, since they
 * can't open the teacher's items in /learn). Nothing goes out when the emitting feature's student side is off.
 */
export async function deliverToStudents(input: DeliverToStudentsInput): Promise<DeliverToStudentsResult> {
  const db = input.db ?? getDb();
  const side = await studentFeaturesFor({ teacherId: input.teacherId, orgId: input.orgId });
  if (!side.deliverable.has(input.feature)) return { mode: 'suppressed', inApp: 0, emailed: 0 };

  const roster = await rosterRecipients(input, db);
  if (roster.length === 0) return { mode: side.portal ? 'portal' : 'email_only', inApp: 0, emailed: 0 };

  if (side.portal) {
    const withAccount = roster.filter((r) => r.userId);
    const withoutAccount = roster.filter((r) => !r.userId);
    const r = withAccount.length
      ? await notifyUsers({
          feature: input.feature,
          type: input.type,
          orgId: input.orgId,
          teacherId: input.teacherId,
          audience: 'student',
          userIds: withAccount.map((x) => x.userId as string),
          title: input.title,
          body: input.body,
          href: input.href,
          data: input.data,
          dedupeKey: input.dedupeKey,
          db,
        })
      : { delivered: 0, emailed: 0 };
    const emailed = input.emailFallback === false ? 0 : await emailStudents(input, withoutAccount, db);
    return { mode: 'portal', inApp: r.delivered, emailed: r.emailed + emailed };
  }
  if (input.emailFallback === false) return { mode: 'email_only', inApp: 0, emailed: 0 };
  return { mode: 'email_only', inApp: 0, emailed: await emailStudents(input, roster, db) };
}

interface RosterRecipient {
  studentId: string;
  userId: string | null;
  email: string;
}

async function rosterRecipients(input: DeliverToStudentsInput, db: Db): Promise<RosterRecipient[]> {
  const out = new Map<string, RosterRecipient>();
  if (input.studentIds?.length) {
    const rows = await db
      .select({ studentId: students.id, userId: students.userId, email: students.email })
      .from(students)
      .where(
        and(
          inArray(students.id, [...input.studentIds]),
          eq(students.orgId, input.orgId),
          isNull(students.archivedAt),
        ),
      );
    for (const r of rows) out.set(r.studentId, r);
  }
  if (input.userIds?.length) {
    const rows = await db
      .select({ studentId: students.id, userId: students.userId, email: users.email })
      .from(students)
      .innerJoin(users, eq(users.id, students.userId))
      .where(
        and(
          inArray(students.userId, [...input.userIds]),
          eq(students.orgId, input.orgId),
          isNull(students.archivedAt),
          isNull(users.disabledAt),
        ),
      );
    for (const r of rows) out.set(r.studentId, r);
  }
  return [...out.values()];
}

/** Email-only delivery (platform email job: not affected by the `notifications` feature). */
async function emailStudents(input: DeliverToStudentsInput, list: readonly RosterRecipient[], db: Db) {
  const url = input.emailUrl;
  let n = 0;
  for (const r of list) {
    const key = `${input.type}:${input.emailKey ?? input.dedupeKey ?? input.href ?? input.title}:${r.studentId}`;
    const res = await enqueue(
      sendEmailJob,
      {
        to: [r.email],
        template: 'notification',
        data: {
          title: input.title,
          ...(input.emailBody || input.body ? { body: input.emailBody ?? input.body } : {}),
          ...(url
            ? { url: url.startsWith('http') ? url : `${getEnv().appUrl}${url}`, actionLabel: actionLabelOf(input.type) }
            : {}),
        },
        idempotencyKey: key,
      },
      { orgId: input.orgId, teacherId: input.teacherId, dedupeKey: `portal-email:${key}:${Date.now()}`, db },
    );
    if (!res.deduped) n += 1;
  }
  return n;
}
