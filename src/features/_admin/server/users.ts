import 'server-only';
import { and, count, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { sessions, users } from '@/db/schema';
import { audit } from '@/lib/audit';
import { getAuth } from '@/lib/auth';
import type { AdminContext } from '@/lib/context';
import { getDb, withTransaction, type Db } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { conflict, external, notFound } from '@/lib/errors';
import { setPlatformRole } from '@/lib/tenancy';
import { sweepAfterAccessChange } from '@/features/_platform';
import { num, queryRows } from './sql';
import { toDateOrNull } from './usage';

export const USER_ROLE_FILTERS = ['all', 'teacher', 'student', 'admin', 'suspended'] as const;
export type UserRoleFilter = (typeof USER_ROLE_FILTERS)[number];

export interface AdminUserRow {
  userId: string;
  name: string;
  email: string;
  isAdmin: boolean;
  suspended: boolean;
  roles: string[];
  workspaces: number;
  lastActiveAt: Date | null;
  createdAt: Date | null;
}

export async function listUsers(
  opts: { role: UserRoleFilter; q?: string; limit: number; offset: number },
  db: Db = getDb(),
): Promise<{ rows: AdminUserRow[]; total: number }> {
  const like = opts.q ? `%${opts.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
  const search = like ? sql`and (u.name ilike ${like} or u.email ilike ${like})` : sql``;
  const roleCond =
    opts.role === 'admin'
      ? sql`and u.platform_role = 'admin'`
      : opts.role === 'suspended'
        ? sql`and u.disabled_at is not null`
        : opts.role === 'teacher' || opts.role === 'student'
          ? sql`and exists (select 1 from memberships m where m.user_id = u.id and m.role = ${opts.role})`
          : sql``;
  const rows = await queryRows<Record<string, unknown>>(
    db,
    sql`
    select u.id, u.name, u.email, u.platform_role, u.disabled_at, u.created_at,
           greatest(u.last_seen_at, (select max(ue.created_at) from usage_events ue where ue.user_id = u.id)) as last_active,
           coalesce((select array_agg(distinct m.role::text) from memberships m where m.user_id = u.id), '{}') as roles,
           (select count(distinct m.org_id) from memberships m where m.user_id = u.id)::int as workspaces,
           count(*) over ()::int as total
      from users u
     where true ${roleCond} ${search}
     order by u.created_at desc, u.name asc
     limit ${opts.limit} offset ${opts.offset}`,
  );
  return {
    total: num(rows[0]?.total),
    rows: rows.map((r) => ({
      userId: String(r.id),
      name: String(r.name),
      email: String(r.email),
      isAdmin: r.platform_role === 'admin',
      suspended: r.disabled_at !== null && r.disabled_at !== undefined,
      roles: Array.isArray(r.roles)
        ? r.roles.map(String)
        : typeof r.roles === 'string'
          ? r.roles
              .replace(/^\{|\}$/g, '')
              .split(',')
              .filter(Boolean)
          : [],
      workspaces: num(r.workspaces),
      lastActiveAt: toDateOrNull(r.last_active),
      createdAt: toDateOrNull(r.created_at),
    })),
  };
}

async function loadUser(db: Db, userId: string) {
  const [u] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      platformRole: users.platformRole,
      disabledAt: users.disabledAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!u) throw notFound('User');
  return u;
}

async function activeAdminCount(db: Db): Promise<number> {
  const [r] = await db
    .select({ n: count() })
    .from(users)
    .where(and(eq(users.platformRole, 'admin'), isNull(users.disabledAt)));
  return r?.n ?? 0;
}

/** Suspends (signs out everywhere, blocks sign-in) or restores an account. Admins can't suspend themselves or the last admin. */
export async function setUserSuspended(
  ctx: AdminContext,
  input: { userId: string; suspended: boolean },
): Promise<void> {
  if (input.userId === ctx.userId && input.suspended) throw conflict('You can’t suspend your own account.');
  await withTransaction(async (tx) => {
    const u = await loadUser(tx, input.userId);
    if ((u.disabledAt !== null) === input.suspended) return;
    if (input.suspended && u.platformRole === 'admin' && (await activeAdminCount(tx)) <= 1) {
      throw conflict('This is the last platform admin. Make someone else an admin first.');
    }
    await tx
      .update(users)
      .set({ disabledAt: input.suspended ? new Date() : null })
      .where(eq(users.id, input.userId));
    if (input.suspended) await tx.delete(sessions).where(eq(sessions.userId, input.userId));
    await audit(
      { userId: ctx.userId },
      input.suspended ? 'user.suspended' : 'user.restored',
      { type: 'user', id: input.userId },
      { suspended: { from: !input.suspended, to: input.suspended } },
      { db: tx },
    );
  });
  if (input.suspended) await sweepAfterAccessChange({ teacherId: input.userId });
}

/** Grants or revokes platform admin. The last active admin can't be removed. */
export async function setUserAdmin(
  ctx: AdminContext,
  input: { userId: string; admin: boolean },
): Promise<void> {
  await withTransaction(async (tx) => {
    // Serialise admin changes so two admins can't remove each other at the same time.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('debrief.platform_admins'))`);
    const u = await loadUser(tx, input.userId);
    const isAdmin = u.platformRole === 'admin';
    if (isAdmin === input.admin) return;
    if (!input.admin && u.disabledAt === null && (await activeAdminCount(tx)) <= 1) {
      throw conflict('You can’t remove the last platform admin. Make someone else an admin first.');
    }
    if (input.admin && u.disabledAt !== null)
      throw conflict('Restore this account before making it an admin.');
    await setPlatformRole(input.userId, input.admin ? 'admin' : null, tx);
    await audit(
      { userId: ctx.userId },
      input.admin ? 'user.admin_granted' : 'user.admin_revoked',
      { type: 'user', id: input.userId },
      { platformRole: { from: u.platformRole, to: input.admin ? 'admin' : null } },
      { db: tx },
    );
  });
}

/** Sends the standard reset-password email (Better Auth). */
export async function sendPasswordReset(
  ctx: AdminContext,
  input: { userId: string },
): Promise<{ email: string }> {
  const u = await loadUser(getDb(), input.userId);
  if (u.disabledAt) throw conflict('Restore this account before sending a reset email.');
  try {
    await getAuth().api.requestPasswordReset({
      body: { email: u.email, redirectTo: `${getEnv().appUrl}/reset-password` },
    });
  } catch (error) {
    throw external('email', error, { message: 'Couldn’t send the reset email. Try again in a minute.' });
  }
  await audit({ userId: ctx.userId }, 'user.password_reset_sent', { type: 'user', id: input.userId });
  return { email: u.email };
}

export async function adminCounts(db: Db = getDb()) {
  const [r] = await db
    .select({
      admins: sql<number>`count(*) filter (where ${users.platformRole} = 'admin' and ${users.disabledAt} is null)::int`,
      suspended: sql<number>`count(*) filter (where ${isNotNull(users.disabledAt)})::int`,
      total: sql<number>`count(*)::int`,
    })
    .from(users);
  return { admins: r?.admins ?? 0, suspended: r?.suspended ?? 0, total: r?.total ?? 0 };
}

// ---------------------------------------------------------------- "view as" summary (read-only)

export interface UserDetail {
  userId: string;
  name: string;
  email: string;
  isAdmin: boolean;
  suspended: boolean;
  emailVerified: boolean;
  timeZone: string;
  createdAt: Date;
  lastActiveAt: Date | null;
  signIns30d: number;
  memberships: { orgId: string; orgName: string; orgType: string; roles: string[] }[];
  /** Where this person is a student: workspace and batches. */
  studentIn: { orgId: string; orgName: string; batches: string[] }[];
  recentEvents: { event: string; createdAt: Date; orgName: string | null }[];
}

export async function userDetail(userId: string, db: Db = getDb()): Promise<UserDetail> {
  const [u] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!u) throw notFound('User');
  const [mems, studentRows, events, signIns] = await Promise.all([
    queryRows<{ org_id: string; org_name: string; org_type: string; role: string }>(
      db,
      sql`select o.id as org_id, o.name as org_name, o.type::text as org_type, m.role::text as role
            from memberships m join organizations o on o.id = m.org_id
           where m.user_id = ${userId} order by o.type, o.name`,
    ),
    queryRows<{ org_id: string; org_name: string; batch_name: string | null }>(
      db,
      sql`select o.id as org_id, o.name as org_name, b.name as batch_name
            from students s join organizations o on o.id = s.org_id
            left join enrollments e on e.student_id = s.id and e.status = 'active'
            left join batches b on b.id = e.batch_id
           where s.user_id = ${userId} order by o.name, b.name`,
    ),
    queryRows<{ event: string; created_at: unknown; org_name: string | null }>(
      db,
      sql`select ue.event, ue.created_at, o.name as org_name from usage_events ue
            left join organizations o on o.id = ue.org_id
           where ue.user_id = ${userId} order by ue.created_at desc limit 15`,
    ),
    db
      .select({ n: count() })
      .from(sessions)
      .where(and(eq(sessions.userId, userId), sql`${sessions.createdAt} >= now() - interval '30 days'`)),
  ]);
  const ms = new Map<string, UserDetail['memberships'][number]>();
  for (const m of mems) {
    const row = ms.get(m.org_id) ?? { orgId: m.org_id, orgName: m.org_name, orgType: m.org_type, roles: [] };
    row.roles.push(m.role);
    ms.set(m.org_id, row);
  }
  const st = new Map<string, UserDetail['studentIn'][number]>();
  for (const s of studentRows) {
    const row = st.get(s.org_id) ?? { orgId: s.org_id, orgName: s.org_name, batches: [] };
    if (s.batch_name) row.batches.push(s.batch_name);
    st.set(s.org_id, row);
  }
  const recentEvents = events.flatMap((e) => {
    const at = toDateOrNull(e.created_at);
    return at ? [{ event: e.event, createdAt: at, orgName: e.org_name }] : [];
  });
  return {
    userId: u.id,
    name: u.name,
    email: u.email,
    isAdmin: u.platformRole === 'admin',
    suspended: u.disabledAt !== null,
    emailVerified: u.emailVerified,
    timeZone: u.timeZone,
    createdAt: u.createdAt,
    lastActiveAt: recentEvents[0]?.createdAt ?? u.lastSeenAt ?? null,
    signIns30d: signIns[0]?.n ?? 0,
    memberships: [...ms.values()],
    studentIn: [...st.values()],
    recentEvents,
  };
}
