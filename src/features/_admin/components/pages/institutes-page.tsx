import 'server-only';
import { notFound } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { DescriptionList } from '@/components/ui/description-list';
import { Grid } from '@/components/ui/grid';
import { Link } from '@/components/ui/link';
import { List, ListItem } from '@/components/ui/list';
import { Page } from '@/components/ui/page';
import { PageHeader } from '@/components/ui/page-header';
import { Stack } from '@/components/ui/stack';
import { StatusBadge } from '@/components/ui/status-badge';
import { EmptyState } from '@/components/ui/empty-state';
import { Avatar } from '@/components/ui/avatar';
import { isAppError } from '@/lib/errors';
import { FEATURE_KEYS, type FeatureKey, type FeatureStatus } from '@/lib/features/keys';
import { PAGE_SIZE } from '../../constants';
import { listAdminFeatures } from '../../server/features';
import { requireAdminPage } from '../../server/guard';
import { instituteDetail, listInstitutes } from '../../server/institutes';
import {
  CreateInstituteButton,
  InstitutePolicyCard,
  InstitutesTable,
  InstituteStatusButton,
} from '../institute-panels';
import type { RawSearchParams } from './usage-page';

function first(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

export async function InstitutesPage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  await requireAdminPage('/admin/institutes');
  const sp = await searchParams;
  const page = Math.max(1, Math.min(10_000, Number(first(sp.page) ?? 1) || 1));
  const q = (first(sp.q) ?? '').trim().slice(0, 80);
  const list = await listInstitutes({ q: q || undefined, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
  return (
    <Page>
      <PageHeader
        eyebrow="Platform admin"
        title="Institutes"
        description="Schools and coaching centres with a shared workspace. Personal workspaces of independent teachers are not listed."
        actions={<CreateInstituteButton />}
      />
      <InstitutesTable rows={list.rows} page={page} pageCount={Math.ceil(list.total / PAGE_SIZE)} />
    </Page>
  );
}

const ROLE_LABEL: Record<string, string> = { owner: 'Owner', admin: 'Admin', teacher: 'Teacher' };

export async function InstituteDetailPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  await requireAdminPage(`/admin/institutes/${orgId}`);
  if (!/^org_[a-z0-9]+$/i.test(orgId)) notFound();
  let detail;
  try {
    detail = await instituteDetail(orgId);
  } catch (error) {
    if (isAppError(error) && error.code === 'NOT_FOUND') notFound();
    throw error;
  }
  if (detail.type !== 'institute') notFound();
  const features = await listAdminFeatures();
  const platform = Object.fromEntries(features.map((f) => [f.key, f.status])) as Record<
    FeatureKey,
    FeatureStatus
  >;
  const blocked = FEATURE_KEYS.filter((k) => !detail.policy[k]).length;
  return (
    <Page>
      <PageHeader
        backHref="/admin/institutes"
        backLabel="Institutes"
        eyebrow="Institute"
        title={detail.name}
        description={`/${detail.slug} · ${detail.timeZone}`}
        meta={
          <StatusBadge status={detail.status} map={{ suspended: { label: 'Suspended', tone: 'danger' } }} />
        }
        actions={<InstituteStatusButton orgId={detail.orgId} name={detail.name} status={detail.status} />}
      />
      <Grid cols="main">
        <Stack gap="lg">
          <Card>
            <CardHeader title="Details" />
            <CardBody>
              <DescriptionList
                items={[
                  {
                    term: 'Owner',
                    description: (
                      <Link
                        href={`/admin/users/${detail.owner.id}`}
                      >{`${detail.owner.name} (${detail.owner.email})`}</Link>
                    ),
                  },
                  {
                    term: 'Highest AI tier',
                    description: detail.aiMaxTier ?? 'No cap',
                    info: 'Teachers here can’t pick a tier above this.',
                  },
                  {
                    term: 'Blocked features',
                    description: blocked ? `${blocked} of ${FEATURE_KEYS.length}` : 'None',
                  },
                  {
                    term: 'Usage',
                    description: (
                      <Link href={`/admin/usage?org=${detail.orgId}`}>See usage in this institute</Link>
                    ),
                  },
                ]}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader
              title="Staff"
              description={`${detail.members.length} owner${detail.members.length === 1 ? '' : 's'}, admins and teachers`}
              info="People with a staff role in this institute. Students are listed on each teacher’s usage page."
            />
            <CardBody>
              {detail.members.length === 0 ? (
                <EmptyState
                  title="No staff yet"
                  description="The owner can invite teachers from the institute console."
                  size="compact"
                />
              ) : (
                <List>
                  {detail.members.map((m) => (
                    <ListItem
                      key={m.userId}
                      leading={<Avatar name={m.name} decorative size="sm" />}
                      title={m.name}
                      description={m.email}
                      href={`/admin/users/${m.userId}`}
                      trailing={
                        <span className="flex flex-wrap gap-1">
                          {m.roles.map((r) => (
                            <Badge key={r} tone={r === 'owner' ? 'accent' : 'neutral'}>
                              {ROLE_LABEL[r] ?? r}
                            </Badge>
                          ))}
                          {m.status === 'suspended' && <Badge tone="danger">Suspended</Badge>}
                        </span>
                      }
                    />
                  ))}
                </List>
              )}
            </CardBody>
          </Card>
        </Stack>
        <InstitutePolicyCard orgId={detail.orgId} policy={detail.policy} platform={platform} />
      </Grid>
    </Page>
  );
}
