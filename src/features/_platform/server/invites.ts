import 'server-only';
import { and, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import {
  batches,
  batchTeachers,
  enrollments,
  invites,
  memberships,
  organizations,
  students,
  users,
} from '@/db/schema';
import { audit } from '@/lib/audit';
import type { Viewer } from '@/lib/context';
import { getDb, withTransaction, type Db } from '@/lib/db';
import { conflict, forbidden, notFound, validation } from '@/lib/errors';
import { getEnv } from '@/lib/env';
import { newId } from '@/lib/ids';
import { enqueue, sendEmailJob } from '@/lib/jobs';
import { logger } from '@/lib/logger';
import { track } from '@/lib/usage';
import { addMember, enrollStudent, ensureTeacher, normalizeEmail, upsertRosterStudent } from '@/lib/tenancy';
import { parseRosterCsv, type RosterRowError } from '../csv';
import { requireBatch, type BatchScope } from './batches';
import { formatJoinCode, hashInviteToken, inviteTokenFor } from './tokens';

const DAY = 24 * 60 * 60 * 1000;
export const DEFAULT_LINK_EXPIRY_DAYS = 14;
export const EMAIL_INVITE_EXPIRY_DAYS = 14;

export function inviteUrl(token: string): string {
  return `${getEnv().appUrl}/invite/${token}`;
}

// ---------------------------------------------------------------- batch link invites

export interface LinkInvite {
  inviteId: string;
  token: string;
  code: string;
  url: string;
  expiresAt: Date;
  useCount: number;
}

function toLinkInvite(row: { id: string; expiresAt: Date; useCount: number }): LinkInvite {
  const token = inviteTokenFor(row.id);
  return {
    inviteId: row.id,
    token,
    code: formatJoinCode(token),
    url: inviteUrl(token),
    expiresAt: row.expiresAt,
    useCount: row.useCount,
  };
}

async function insertInvite(
  values: Omit<typeof invites.$inferInsert, 'id' | 'tokenHash'>,
  db: Db = getDb(),
): Promise<{ id: string; token: string; expiresAt: Date; useCount: number }> {
  const id = newId('inv');
  const token = inviteTokenFor(id);
  const [row] = await db
    .insert(invites)
    .values({ ...values, id, tokenHash: hashInviteToken(token) })
    .returning({ id: invites.id, expiresAt: invites.expiresAt, useCount: invites.useCount });
  if (!row) throw new Error('insertInvite: insert returned nothing');
  return { ...row, token };
}

/** The batch's current share link, created on first use (14 days, unlimited uses). */
export async function getOrCreateLinkInvite(scope: BatchScope, batchId: string): Promise<LinkInvite> {
  await requireBatch(scope, batchId);
  const db = getDb();
  const [active] = await db
    .select({ id: invites.id, expiresAt: invites.expiresAt, useCount: invites.useCount })
    .from(invites)
    .where(
      and(
        eq(invites.orgId, scope.orgId),
        eq(invites.batchId, batchId),
        eq(invites.kind, 'batch'),
        isNull(invites.email),
        isNull(invites.revokedAt),
        gt(invites.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(invites.createdAt))
    .limit(1);
  if (active) return toLinkInvite(active);
  return toLinkInvite(
    await insertInvite({
      orgId: scope.orgId,
      kind: 'batch',
      role: 'student',
      batchId,
      invitedById: scope.userId,
      maxUses: null,
      expiresAt: new Date(Date.now() + DEFAULT_LINK_EXPIRY_DAYS * DAY),
    }),
  );
}

/** Revokes the current link (old links stop working) and creates a new one. */
export async function regenerateLinkInvite(
  scope: BatchScope,
  batchId: string,
  expiryDays: number,
): Promise<LinkInvite> {
  await requireBatch(scope, batchId);
  return withTransaction(async (tx) => {
    await tx
      .update(invites)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(invites.orgId, scope.orgId),
          eq(invites.batchId, batchId),
          isNull(invites.email),
          isNull(invites.revokedAt),
        ),
      );
    const created = await insertInvite(
      {
        orgId: scope.orgId,
        kind: 'batch',
        role: 'student',
        batchId,
        invitedById: scope.userId,
        maxUses: null,
        expiresAt: new Date(Date.now() + expiryDays * DAY),
      },
      tx,
    );
    await audit(
      { userId: scope.userId, orgId: scope.orgId },
      'invite.link_regenerated',
      { type: 'batch', id: batchId },
      {
        expiryDays,
      },
      { db: tx },
    );
    return toLinkInvite(created);
  });
}

// ---------------------------------------------------------------- batch email invites + CSV import

export interface InviteReport {
  invited: string[];
  alreadyJoined: string[];
  added: string[];
  errors: RosterRowError[];
  duplicates: RosterRowError[];
}

async function inviterAndNames(scope: BatchScope, batchId: string) {
  const db = getDb();
  const [row] = await db
    .select({ batch: batches.name, org: organizations.name })
    .from(batches)
    .innerJoin(organizations, eq(organizations.id, batches.orgId))
    .where(and(eq(batches.id, batchId), eq(batches.orgId, scope.orgId)))
    .limit(1);
  if (!row) throw notFound('Batch');
  const [inviter] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, scope.userId))
    .limit(1);
  return { ...row, inviter: inviter?.name ?? 'Your teacher' };
}

/**
 * Adds people to the batch roster and emails each an invite (one use, 14 days). People who already joined with an
 * account are enrolled without an email. With `sendEmails: false` they are only added (email-only delivery until
 * they accept a link).
 */
export async function inviteToBatch(
  scope: BatchScope,
  batchId: string,
  people: { name: string; email: string }[],
  options: { message?: string; sendEmails?: boolean; via?: 'invite' | 'import' } = {},
): Promise<InviteReport> {
  await requireBatch(scope, batchId);
  const names = await inviterAndNames(scope, batchId);
  const report: InviteReport = { invited: [], alreadyJoined: [], added: [], errors: [], duplicates: [] };
  const sendEmails = options.sendEmails ?? true;
  for (const person of people) {
    const email = normalizeEmail(person.email);
    await withTransaction(async (tx) => {
      const { studentId } = await upsertRosterStudent(
        {
          orgId: scope.orgId,
          name: person.name,
          email,
          addedVia: options.via ?? 'invite',
          addedById: scope.userId,
        },
        tx,
      );
      await enrollStudent({ batchId, studentId }, tx);
      const [student] = await tx
        .select({ userId: students.userId })
        .from(students)
        .where(eq(students.id, studentId))
        .limit(1);
      if (student?.userId) {
        report.alreadyJoined.push(email);
        return;
      }
      if (!sendEmails) {
        report.added.push(email);
        return;
      }
      // One open email invite per person and batch: revoke older ones.
      await tx
        .update(invites)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(invites.orgId, scope.orgId),
            eq(invites.batchId, batchId),
            eq(invites.email, email),
            isNull(invites.acceptedAt),
            isNull(invites.revokedAt),
          ),
        );
      const created = await insertInvite(
        {
          orgId: scope.orgId,
          kind: 'batch',
          role: 'student',
          batchId,
          email,
          invitedById: scope.userId,
          message: options.message ?? null,
          maxUses: 1,
          expiresAt: new Date(Date.now() + EMAIL_INVITE_EXPIRY_DAYS * DAY),
          lastSentAt: new Date(),
        },
        tx,
      );
      await tx.update(students).set({ invitedAt: new Date() }).where(eq(students.id, studentId));
      await enqueue(
        sendEmailJob,
        {
          to: [email],
          template: 'invite-batch',
          data: {
            inviterName: names.inviter,
            batchName: names.batch,
            workspaceName: names.org,
            url: inviteUrl(created.token),
            ...(options.message ? { message: options.message } : {}),
          },
          idempotencyKey: `invite:${created.id}`,
        },
        { orgId: scope.orgId, teacherId: scope.userId, db: tx },
      );
      report.invited.push(email);
    });
  }
  await track({ kind: 'teacher', userId: scope.userId, orgId: scope.orgId }, '_platform.students_invited', {
    invited: report.invited.length,
    added: report.added.length,
    via: options.via ?? 'invite',
  });
  return report;
}

export async function importRosterCsv(
  scope: BatchScope,
  batchId: string,
  csv: string,
  options: { sendEmails: boolean },
): Promise<InviteReport> {
  const parsed = parseRosterCsv(csv);
  if (!parsed.rows.length && !parsed.errors.length) {
    throw validation({ csv: ['The file has no rows. Use one student per line: name,email'] });
  }
  const report = parsed.rows.length
    ? await inviteToBatch(scope, batchId, parsed.rows, { sendEmails: options.sendEmails, via: 'import' })
    : { invited: [], alreadyJoined: [], added: [], errors: [], duplicates: [] };
  return { ...report, errors: parsed.errors, duplicates: parsed.duplicates };
}

export interface PendingInvite {
  inviteId: string;
  email: string;
  sentAt: Date | null;
  expiresAt: Date;
  expired: boolean;
}

export async function listPendingBatchInvites(scope: BatchScope, batchId: string): Promise<PendingInvite[]> {
  await requireBatch(scope, batchId);
  const rows = await getDb()
    .select({
      id: invites.id,
      email: invites.email,
      lastSentAt: invites.lastSentAt,
      expiresAt: invites.expiresAt,
    })
    .from(invites)
    .where(
      and(
        eq(invites.orgId, scope.orgId),
        eq(invites.batchId, batchId),
        isNull(invites.acceptedAt),
        isNull(invites.revokedAt),
        sql`${invites.email} is not null`,
      ),
    )
    .orderBy(desc(invites.createdAt));
  const now = Date.now();
  return rows.map((r) => ({
    inviteId: r.id,
    email: r.email ?? '',
    sentAt: r.lastSentAt,
    expiresAt: r.expiresAt,
    expired: r.expiresAt.getTime() <= now,
  }));
}

async function requireInviteInOrg(orgId: string, inviteId: string) {
  const [row] = await getDb()
    .select()
    .from(invites)
    .where(and(eq(invites.id, inviteId), eq(invites.orgId, orgId)))
    .limit(1);
  if (!row) throw notFound('Invite');
  return row;
}

export async function revokeBatchInvite(scope: BatchScope, inviteId: string): Promise<void> {
  const invite = await requireInviteInOrg(scope.orgId, inviteId);
  if (!invite.batchId) throw notFound('Invite');
  await requireBatch(scope, invite.batchId);
  await getDb().update(invites).set({ revokedAt: new Date() }).where(eq(invites.id, inviteId));
}

/** Sends the same invite again and extends it by 14 days. */
export async function resendBatchInvite(scope: BatchScope, inviteId: string): Promise<void> {
  const invite = await requireInviteInOrg(scope.orgId, inviteId);
  if (!invite.batchId || !invite.email || invite.acceptedAt || invite.revokedAt) throw notFound('Invite');
  await requireBatch(scope, invite.batchId);
  const names = await inviterAndNames(scope, invite.batchId);
  await withTransaction(async (tx) => {
    await tx
      .update(invites)
      .set({ lastSentAt: new Date(), expiresAt: new Date(Date.now() + EMAIL_INVITE_EXPIRY_DAYS * DAY) })
      .where(eq(invites.id, inviteId));
    await enqueue(
      sendEmailJob,
      {
        to: [invite.email ?? ''],
        template: 'invite-batch',
        data: {
          inviterName: names.inviter,
          batchName: names.batch,
          workspaceName: names.org,
          url: inviteUrl(inviteTokenFor(invite.id)),
        },
        idempotencyKey: `invite:${invite.id}:${Date.now()}`,
      },
      { orgId: scope.orgId, teacherId: scope.userId, db: tx },
    );
  });
}

// ---------------------------------------------------------------- institute (workspace) invites

export async function inviteToInstitute(
  actor: { userId: string; orgId: string; role: 'owner' | 'admin' | 'platform_admin' },
  emails: string[],
  role: 'teacher' | 'admin',
  message?: string,
): Promise<{ invited: string[]; alreadyMembers: string[] }> {
  // Only the owner (or a platform admin) decides who becomes an admin — same rule as `setMemberAdmin`.
  if (role === 'admin' && actor.role === 'admin') throw forbidden('Only the owner can invite admins.');
  const db = getDb();
  const [org] = await db
    .select({ name: organizations.name, type: organizations.type })
    .from(organizations)
    .where(eq(organizations.id, actor.orgId))
    .limit(1);
  if (!org || org.type !== 'institute') throw notFound('Institute');
  const [inviter] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, actor.userId))
    .limit(1);
  const out = { invited: [] as string[], alreadyMembers: [] as string[] };
  for (const raw of emails) {
    const email = normalizeEmail(raw);
    const [member] = await db
      .select({ id: memberships.id })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.orgId, actor.orgId),
          eq(users.email, email),
          eq(memberships.role, role),
          eq(memberships.status, 'active'),
        ),
      )
      .limit(1);
    if (member) {
      out.alreadyMembers.push(email);
      continue;
    }
    await withTransaction(async (tx) => {
      await tx
        .update(invites)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(invites.orgId, actor.orgId),
            eq(invites.kind, 'workspace'),
            eq(invites.email, email),
            isNull(invites.acceptedAt),
            isNull(invites.revokedAt),
          ),
        );
      const created = await insertInvite(
        {
          orgId: actor.orgId,
          kind: 'workspace',
          role,
          email,
          invitedById: actor.userId,
          message: message ?? null,
          maxUses: 1,
          expiresAt: new Date(Date.now() + EMAIL_INVITE_EXPIRY_DAYS * DAY),
          lastSentAt: new Date(),
        },
        tx,
      );
      await enqueue(
        sendEmailJob,
        {
          to: [email],
          template: 'invite-institute',
          data: {
            inviterName: inviter?.name ?? 'Your institute',
            workspaceName: org.name,
            role: role === 'admin' ? 'an admin' : 'a teacher',
            url: inviteUrl(created.token),
            ...(message ? { message } : {}),
          },
          idempotencyKey: `invite:${created.id}`,
        },
        { orgId: actor.orgId, db: tx },
      );
      await audit(
        { userId: actor.userId, orgId: actor.orgId },
        'institute.member_invited',
        { type: 'invite', id: created.id },
        {
          email,
          role,
        },
        { db: tx },
      );
    });
    out.invited.push(email);
  }
  return out;
}

export interface InstituteInviteRow {
  inviteId: string;
  email: string;
  role: string;
  sentAt: Date | null;
  expiresAt: Date;
  expired: boolean;
}

export async function listInstituteInvites(orgId: string): Promise<InstituteInviteRow[]> {
  const rows = await getDb()
    .select()
    .from(invites)
    .where(
      and(
        eq(invites.orgId, orgId),
        eq(invites.kind, 'workspace'),
        isNull(invites.acceptedAt),
        isNull(invites.revokedAt),
      ),
    )
    .orderBy(desc(invites.createdAt));
  const now = Date.now();
  return rows.map((r) => ({
    inviteId: r.id,
    email: r.email ?? '',
    role: r.role,
    sentAt: r.lastSentAt,
    expiresAt: r.expiresAt,
    expired: r.expiresAt.getTime() <= now,
  }));
}

export async function revokeInstituteInvite(
  actor: { orgId: string; role: 'owner' | 'admin' | 'platform_admin' },
  inviteId: string,
): Promise<void> {
  const invite = await requireInviteInOrg(actor.orgId, inviteId);
  if (invite.kind !== 'workspace') throw notFound('Invite');
  if (invite.role === 'admin' && actor.role === 'admin') throw forbidden('Only the owner can revoke an admin invite.');
  await getDb().update(invites).set({ revokedAt: new Date() }).where(eq(invites.id, inviteId));
}

/** Open institute invites addressed to the viewer's email (Settings → Workspaces). */
export async function invitesForEmail(email: string) {
  const rows = await getDb()
    .select({
      id: invites.id,
      role: invites.role,
      orgName: organizations.name,
      inviterName: users.name,
      expiresAt: invites.expiresAt,
    })
    .from(invites)
    .innerJoin(organizations, eq(organizations.id, invites.orgId))
    .innerJoin(users, eq(users.id, invites.invitedById))
    .where(
      and(
        eq(invites.email, normalizeEmail(email)),
        eq(invites.kind, 'workspace'),
        isNull(invites.acceptedAt),
        isNull(invites.revokedAt),
        gt(invites.expiresAt, new Date()),
      ),
    );
  return rows.map((r) => ({ ...r, url: `/invite/${inviteTokenFor(r.id)}` }));
}

// ---------------------------------------------------------------- lookup + accept

export type InviteStatus = 'valid' | 'expired' | 'revoked' | 'used' | 'not_found';

export interface InviteDetails {
  status: InviteStatus;
  inviteId: string | null;
  kind: 'workspace' | 'batch' | null;
  role: 'owner' | 'admin' | 'teacher' | 'student' | null;
  email: string | null;
  orgId: string | null;
  orgName: string | null;
  orgSlug: string | null;
  orgType: 'personal' | 'institute' | null;
  brandColor: string | null;
  batchId: string | null;
  batchName: string | null;
  inviterName: string | null;
  message: string | null;
  expiresAt: Date | null;
}

const NOT_FOUND_INVITE: InviteDetails = {
  status: 'not_found',
  inviteId: null,
  kind: null,
  role: null,
  email: null,
  orgId: null,
  orgName: null,
  orgSlug: null,
  orgType: null,
  brandColor: null,
  batchId: null,
  batchName: null,
  inviterName: null,
  message: null,
  expiresAt: null,
};

export async function lookupInvite(token: string): Promise<InviteDetails> {
  const db = getDb();
  const [row] = await db
    .select({
      invite: invites,
      orgName: organizations.name,
      orgSlug: organizations.slug,
      orgType: organizations.type,
      orgStatus: organizations.status,
      brandColor: organizations.brandColor,
      inviterName: users.name,
    })
    .from(invites)
    .innerJoin(organizations, eq(organizations.id, invites.orgId))
    .innerJoin(users, eq(users.id, invites.invitedById))
    .where(eq(invites.tokenHash, hashInviteToken(token)))
    .limit(1);
  if (!row || row.orgStatus === 'suspended') return NOT_FOUND_INVITE;
  const inv = row.invite;
  let batchName: string | null = null;
  let batchArchived = false;
  if (inv.batchId) {
    const [b] = await db
      .select({ name: batches.name, archivedAt: batches.archivedAt })
      .from(batches)
      .where(eq(batches.id, inv.batchId))
      .limit(1);
    batchName = b?.name ?? null;
    batchArchived = !b || b.archivedAt !== null;
  }
  const status: InviteStatus =
    inv.revokedAt || batchArchived
      ? 'revoked'
      : inv.maxUses !== null && inv.useCount >= inv.maxUses
        ? 'used'
        : inv.expiresAt.getTime() <= Date.now()
          ? 'expired'
          : 'valid';
  return {
    status,
    inviteId: inv.id,
    kind: inv.kind,
    role: inv.role,
    email: inv.email,
    orgId: inv.orgId,
    orgName: row.orgName,
    orgSlug: row.orgSlug,
    orgType: row.orgType,
    brandColor: row.brandColor,
    batchId: inv.batchId,
    batchName,
    inviterName: row.inviterName,
    message: inv.message,
    expiresAt: inv.expiresAt,
  };
}

/** True when the viewer already has what the invite gives (enrolled in the batch / holds the role). */
export async function alreadyAccepted(viewer: Viewer, details: InviteDetails): Promise<boolean> {
  if (!details.orgId) return false;
  if (details.kind === 'workspace') {
    const roles = viewer.memberships.find((m) => m.orgId === details.orgId)?.roles ?? [];
    return details.role !== null && roles.includes(details.role);
  }
  if (!details.batchId) return false;
  const [row] = await getDb()
    .select({ status: enrollments.status })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(
      and(
        eq(enrollments.batchId, details.batchId),
        eq(students.userId, viewer.userId),
        eq(enrollments.status, 'active'),
        isNull(students.archivedAt),
      ),
    )
    .limit(1);
  return Boolean(row);
}

export interface AcceptResult {
  kind: 'workspace' | 'batch';
  orgId: string;
  orgName: string;
  batchName: string | null;
  alreadyMember: boolean;
  redirectTo: string;
}

const STATUS_MESSAGES: Record<Exclude<InviteStatus, 'valid'>, string> = {
  not_found: "This invite link isn't valid. Ask for a new one.",
  expired: 'This invite has expired. Ask for a new one.',
  revoked: 'This invite was cancelled. Ask for a new one.',
  used: 'This invite has already been used.',
};

/** Accepts an invite for the signed-in viewer. Idempotent for people who are already in. */
export async function acceptInvite(viewer: Viewer, token: string): Promise<AcceptResult> {
  const details = await lookupInvite(token);
  if (details.status !== 'valid' || !details.inviteId || !details.orgId || !details.kind) {
    throw conflict(STATUS_MESSAGES[details.status === 'valid' ? 'not_found' : details.status]);
  }
  if (details.email && normalizeEmail(details.email) !== normalizeEmail(viewer.email)) {
    throw forbidden(
      `This invite was sent to ${details.email}. Sign in with that email to accept it, or ask for a new invite.`,
    );
  }
  const orgId = details.orgId;
  const inviteId = details.inviteId;
  const result = await withTransaction(async (tx): Promise<AcceptResult> => {
    // Count the use atomically so a one-use invite can't be accepted twice in parallel.
    const claim = await tx
      .update(invites)
      .set({
        useCount: sql`${invites.useCount} + 1`,
        acceptedAt: sql`coalesce(${invites.acceptedAt}, now())`,
        acceptedById: sql`coalesce(${invites.acceptedById}, ${viewer.userId})`,
      })
      .where(
        and(
          eq(invites.id, inviteId),
          isNull(invites.revokedAt),
          or(isNull(invites.maxUses), sql`${invites.useCount} < ${invites.maxUses}`),
        ),
      )
      .returning({ id: invites.id });
    if (!claim.length) throw conflict(STATUS_MESSAGES.used);

    if (details.kind === 'batch') {
      const batchId = details.batchId;
      if (!batchId) throw conflict(STATUS_MESSAGES.not_found);
      const [teaches] = await tx
        .select({ userId: batchTeachers.userId })
        .from(batchTeachers)
        .where(and(eq(batchTeachers.batchId, batchId), eq(batchTeachers.userId, viewer.userId)))
        .limit(1);
      if (teaches) throw forbidden('You teach this batch, so you can’t join it as a student.');
      // A roster row for this account (any email) wins; else upsert by the viewer's email.
      const [linked] = await tx
        .select({ id: students.id, archivedAt: students.archivedAt })
        .from(students)
        .where(and(eq(students.orgId, orgId), eq(students.userId, viewer.userId)))
        .limit(1);
      // A shared batch link must not undo a removal: someone taken off the batch (or the roster) needs the teacher
      // to add them again (an email invite addressed to them, or the roster).
      if (!details.email) {
        const [prior] = linked
          ? await tx
              .select({ status: enrollments.status })
              .from(enrollments)
              .where(and(eq(enrollments.batchId, batchId), eq(enrollments.studentId, linked.id)))
              .limit(1)
          : [];
        if (linked?.archivedAt || prior?.status === 'removed') {
          throw forbidden('You were removed from this batch. Ask your teacher to add you again.');
        }
      }
      const studentId =
        linked?.id ??
        (
          await upsertRosterStudent(
            { orgId, name: viewer.name, email: viewer.email, userId: viewer.userId, addedVia: 'invite' },
            tx,
          )
        ).studentId;
      if (linked) await tx.update(students).set({ archivedAt: null }).where(eq(students.id, linked.id));
      const [already] = await tx
        .select({ status: enrollments.status })
        .from(enrollments)
        .where(and(eq(enrollments.batchId, batchId), eq(enrollments.studentId, studentId)))
        .limit(1);
      await enrollStudent({ batchId, studentId }, tx);
      await addMember(orgId, viewer.userId, 'student', { db: tx, invitedById: null });
      return {
        kind: 'batch',
        orgId,
        orgName: details.orgName ?? '',
        batchName: details.batchName,
        alreadyMember: already?.status === 'active' && Boolean(linked),
        redirectTo: '/learn',
      };
    }

    const role = details.role === 'admin' ? 'admin' : 'teacher';
    const existing = viewer.memberships.find((m) => m.orgId === orgId)?.roles ?? [];
    await addMember(orgId, viewer.userId, role, { db: tx });
    if (role === 'teacher') await ensureTeacher(viewer.userId, { db: tx });
    await audit(
      { userId: viewer.userId, orgId },
      'institute.member_joined',
      { type: 'invite', id: inviteId },
      {
        role,
      },
      { db: tx },
    );
    return {
      kind: 'workspace',
      orgId,
      orgName: details.orgName ?? '',
      batchName: null,
      alreadyMember: existing.includes(role),
      redirectTo: role === 'admin' ? `/institute/${details.orgSlug ?? ''}` : '/teach',
    };
  });
  logger.info({ inviteId, kind: result.kind, userId: viewer.userId }, 'invite accepted');
  await track(
    {
      kind: 'explicit',
      userId: viewer.userId,
      role: result.kind === 'batch' ? 'student' : 'teacher',
      orgId,
      teacherId: null,
    },
    '_platform.invite_accepted',
    { kind: result.kind },
  );
  return result;
}
