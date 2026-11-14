import 'server-only';
import { notFound } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { DescriptionList } from '@/components/ui/description-list';
import { EmptyState } from '@/components/ui/empty-state';
import { Grid } from '@/components/ui/grid';
import { Link } from '@/components/ui/link';
import { List, ListItem } from '@/components/ui/list';
import { Page } from '@/components/ui/page';
import { PageHeader } from '@/components/ui/page-header';
import { Stack } from '@/components/ui/stack';
import { Stat, StatGrid } from '@/components/ui/stat';
import { Timeline } from '@/components/ui/timeline';
import { teacherMonthlyCost } from '@/lib/billing';
import { formatDateTime } from '@/lib/dates';
import { isAppError } from '@/lib/errors';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import { formatINR } from '@/lib/money';
import { PAGE_SIZE } from '../../constants';
import { formatCount, formatUsd } from '../../format';
import { checkAiBudget } from '../../server/ai';
import { requireAdminPage } from '../../server/guard';
import {
  adminCounts,
  listUsers,
  USER_ROLE_FILTERS,
  userDetail,
  type UserRoleFilter,
} from '../../server/users';
import { teacherSummary } from '../../server/usage';
import { FeatureChips } from '../usage-panels';
import { UserActions, UsersTable } from '../user-panels';
import type { RawSearchParams } from './usage-page';

function first(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

export async function UsersPage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  const ctx = await requireAdminPage('/admin/users');
  const sp = await searchParams;
  const roleRaw = first(sp.role) ?? 'all';
  const role: UserRoleFilter = (USER_ROLE_FILTERS as readonly string[]).includes(roleRaw)
    ? (roleRaw as UserRoleFilter)
    : 'all';
  const page = Math.max(1, Math.min(10_000, Number(first(sp.page) ?? 1) || 1));
  const q = (first(sp.q) ?? '').trim().slice(0, 80);
  const [list, counts] = await Promise.all([
    listUsers({ role, q: q || undefined, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    adminCounts(),
  ]);
  return (
    <Page>
      <PageHeader
        eyebrow="Platform admin"
        title="Users"
        description="Every account on Debrief: teachers, students and admins. Open someone to see what they see."
      />
      <StatGrid>
        <Stat
          label="Accounts"
          value={formatCount(counts.total)}
          info="Every account, including suspended ones."
        />
        <Stat
          label="Platform admins"
          value={formatCount(counts.admins)}
          tone="accent"
          info="Active accounts with access to this console. The last one can’t be removed or suspended."
        />
        <Stat
          label="Suspended"
          value={formatCount(counts.suspended)}
          tone={counts.suspended ? 'danger' : undefined}
          info="Accounts that can’t sign in until restored."
        />
      </StatGrid>
      <UsersTable
        rows={list.rows.map((r) => ({
          ...r,
          lastActiveAt: r.lastActiveAt ? r.lastActiveAt.toISOString() : null,
          createdAt: r.createdAt ? r.createdAt.toISOString() : null,
        }))}
        total={list.total}
        page={page}
        pageCount={Math.ceil(list.total / PAGE_SIZE)}
        role={role}
        viewerId={ctx.userId}
      />
    </Page>
  );
}

const ROLE_LABEL: Record<string, string> = {
  owner: 'Owner',
  admin: 'Workspace admin',
  teacher: 'Teacher',
  student: 'Student',
};

export async function UserDetailPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  const ctx = await requireAdminPage(`/admin/users/${userId}`);
  if (!/^usr_[a-z0-9]+$/i.test(userId)) notFound();
  let user;
  try {
    user = await userDetail(userId);
  } catch (error) {
    if (isAppError(error) && error.code === 'NOT_FOUND') notFound();
    throw error;
  }
  const isTeacher = user.memberships.some((m) => m.roles.includes('teacher'));
  const [teacher, cost, budget] = isTeacher
    ? await Promise.all([teacherSummary(userId), teacherMonthlyCost(userId), checkAiBudget(userId)])
    : [null, null, null];
  return (
    <Page>
      <PageHeader
        backHref="/admin/users"
        backLabel="Users"
        eyebrow="Account (read-only view)"
        title={user.name}
        description={user.email}
        meta={
          <span className="flex flex-wrap gap-1">
            {user.isAdmin && <Badge tone="accent">Platform admin</Badge>}
            {user.suspended && <Badge tone="danger">Suspended</Badge>}
            {!user.emailVerified && <Badge tone="warning">Email not verified</Badge>}
          </span>
        }
        actions={
          <UserActions
            userId={user.userId}
            name={user.name}
            isAdmin={user.isAdmin}
            suspended={user.suspended}
            isSelf={user.userId === ctx.userId}
          />
        }
      />
      <StatGrid>
        <Stat
          label="Sign-ins"
          value={formatCount(user.signIns30d)}
          unit="30 d"
          info="New sessions started in the last 30 days."
        />
        <Stat
          label="Last active"
          value={user.lastActiveAt ? formatDateTime(user.lastActiveAt) : 'Never'}
          info="The latest recorded activity (or visit) of this person."
        />
        {cost && (
          <Stat
            label="Monthly price"
            value={formatINR(cost.totalPaise)}
            info="What this teacher’s current feature selection costs per month (base fee + features + tax)."
            tone="accent"
          />
        )}
        {budget && (
          <Stat
            label="AI this month"
            value={formatUsd(budget.spentMicroUsd)}
            unit={budget.capMicroUsd ? `of ${formatUsd(budget.capMicroUsd)}` : undefined}
            info="OpenRouter cost of this teacher’s AI calls since the 1st, against their cap."
            tone={budget.state === 'over' ? 'danger' : budget.state === 'warning' ? 'warning' : undefined}
          />
        )}
      </StatGrid>
      <Grid cols="main">
        <Stack gap="lg">
          <Card>
            <CardHeader
              title="Workspaces"
              info="Where this person works or studies, and their role in each."
            />
            <CardBody>
              {user.memberships.length === 0 ? (
                <EmptyState
                  title="Not in any workspace"
                  description="They signed up but haven’t joined or created a workspace."
                  size="compact"
                />
              ) : (
                <List>
                  {user.memberships.map((m) => (
                    <ListItem
                      key={m.orgId}
                      title={m.orgName}
                      description={m.orgType === 'personal' ? 'Personal workspace' : 'Institute'}
                      href={m.orgType === 'institute' ? `/admin/institutes/${m.orgId}` : undefined}
                      trailing={
                        <span className="flex flex-wrap gap-1">
                          {m.roles.map((r) => (
                            <Badge key={r} tone="neutral">
                              {ROLE_LABEL[r] ?? r}
                            </Badge>
                          ))}
                        </span>
                      }
                    />
                  ))}
                </List>
              )}
            </CardBody>
          </Card>
          {user.studentIn.length > 0 && (
            <Card>
              <CardHeader title="Batches as a student" />
              <CardBody>
                <DescriptionList
                  items={user.studentIn.map((s) => ({
                    term: s.orgName,
                    description: s.batches.join(', ') || 'Not in a batch',
                  }))}
                />
              </CardBody>
            </Card>
          )}
          {teacher && (
            <Card>
              <CardHeader
                title="What this teacher has"
                info="Features they selected (what they pay for). Students get the student side of these."
                actions={<Link href={`/admin/usage/${userId}`}>Usage and students</Link>}
              />
              <CardBody>
                <DescriptionList
                  items={[
                    { term: 'AI tier', description: teacher.aiTier ?? 'Standard (default)' },
                    {
                      term: 'Features',
                      description: (
                        <FeatureChips names={teacher.features.map((k) => FEATURE_CATALOG[k].name)} />
                      ),
                    },
                  ]}
                />
              </CardBody>
            </Card>
          )}
        </Stack>
        <Card>
          <CardHeader title="Recent activity" info="The last 15 usage events recorded for this person." />
          <CardBody>
            {user.recentEvents.length === 0 ? (
              <EmptyState title="No activity yet" size="compact" />
            ) : (
              <Timeline
                items={user.recentEvents.map((e, i) => ({
                  id: `${i}`,
                  title: e.event,
                  time: formatDateTime(e.createdAt),
                  dateTime: e.createdAt.toISOString(),
                  description: e.orgName ?? undefined,
                }))}
              />
            )}
          </CardBody>
        </Card>
      </Grid>
    </Page>
  );
}
