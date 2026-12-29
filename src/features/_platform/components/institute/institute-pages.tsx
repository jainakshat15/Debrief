import 'server-only';
import { GraduationCap } from 'lucide-react';
import {
  Alert,
  Badge,
  Card,
  CardBody,
  Chip,
  EmptyState,
  Page,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui';
import { getInstituteContext } from '@/lib/context';
import { formatDate } from '@/lib/dates';
import { loadPlatformFeatures } from '@/lib/features';
import { AI_FEATURES } from '@/lib/features/catalog';
import {
  listInstituteMembers,
  listInstituteStudents,
  loadInstitutePolicy,
  loadInstituteSettings,
} from '../../server/institutes';
import { listInstituteInvites } from '../../server/invites';
import { recallEnabled } from '@/lib/recall';
import { BrandingForm, InstituteSettingsForm } from './institute-settings-forms';
import { PolicyManager } from './policy-manager';
import { TeachersManager } from './teachers-manager';

export async function InstituteTeachersPage({ slug }: { slug: string }) {
  const ctx = await getInstituteContext(slug);
  const [members, invites] = await Promise.all([listInstituteMembers(ctx), listInstituteInvites(ctx.orgId)]);
  return (
    <Page>
      <PageHeader
        title="Teachers"
        description="Invite teachers and admins, change roles, or remove someone from the institute."
      />
      <TeachersManager
        orgId={ctx.orgId}
        orgName={ctx.org.name}
        canManageAdmins={ctx.role !== 'admin'}
        members={members.map((m) => ({
          userId: m.userId,
          name: m.name,
          email: m.email,
          roles: m.roles,
          batchCount: m.batchCount,
          joinedOn: formatDate(m.joinedAt),
          isYou: m.userId === ctx.userId,
        }))}
        invites={invites.map((i) => ({
          inviteId: i.inviteId,
          email: i.email,
          role: i.role,
          sentOn: i.sentAt ? formatDate(i.sentAt) : null,
          expired: i.expired,
        }))}
      />
    </Page>
  );
}

export async function InstituteStudentsPage({ slug }: { slug: string }) {
  const ctx = await getInstituteContext(slug);
  const rows = await listInstituteStudents(ctx);
  return (
    <Page>
      <PageHeader
        title="Students"
        description="Everyone on a roster in this institute. Teachers add and remove students from their batches."
        info="Joined means the student signed in to the student portal. Others get class emails until they join."
        meta={
          <span className="text-small text-ink-3">
            {rows.length} student{rows.length === 1 ? '' : 's'} · {rows.filter((r) => r.hasAccount).length}{' '}
            joined
          </span>
        }
      />
      {rows.length === 0 ? (
        <EmptyState
          icon={<GraduationCap />}
          title="No students yet"
          description="Students appear here when teachers invite them to a batch."
        />
      ) : (
        <TableContainer stickyFirstColumn bordered>
          <Table className="min-w-[640px]">
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Batches</TableHead>
                <TableHead>Student portal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.studentId}>
                  <TableCell className="font-semibold text-ink">{r.name}</TableCell>
                  <TableCell>{r.email}</TableCell>
                  <TableCell>
                    <span className="flex flex-wrap gap-1">
                      {r.batches.length ? (
                        r.batches.map((b) => <Chip key={b}>{b}</Chip>)
                      ) : (
                        <span className="text-ink-3">Not in a batch</span>
                      )}
                    </span>
                  </TableCell>
                  <TableCell>
                    {r.hasAccount ? (
                      <Badge tone="success">Joined</Badge>
                    ) : (
                      <Badge tone="neutral">No account yet</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Page>
  );
}

export async function InstituteFeaturesPage({ slug }: { slug: string }) {
  const ctx = await getInstituteContext(slug);
  const rows = await loadInstitutePolicy(ctx);
  const blocked = rows.filter((r) => !r.allowed).length;
  return (
    <Page>
      <PageHeader
        title="Features"
        description="Choose which Debrief features teachers may use in this institute’s classes. Each teacher still picks their own features."
        info="Blocking a feature hides it for every teacher in this institute, and for their students here. Their data is kept. Teachers can still use it in their personal workspace."
        meta={
          <span className="text-small text-ink-3">
            {blocked ? `${blocked} blocked` : 'Everything Debrief offers is allowed'}
          </span>
        }
      />
      {blocked > 0 && (
        <Alert tone="info" title="Teachers see blocked features as locked">
          In their feature settings they read “Your institute doesn’t allow this one here.”
        </Alert>
      )}
      <PolicyManager
        orgId={ctx.orgId}
        items={rows.map((r) => ({
          key: r.key,
          offered: r.offered,
          allowed: r.allowed,
          teachersUsing: r.teachersUsing,
        }))}
      />
    </Page>
  );
}

export async function InstituteSettingsPage({ slug }: { slug: string }) {
  const ctx = await getInstituteContext(slug);
  const [s, platform] = await Promise.all([loadInstituteSettings(ctx), loadPlatformFeatures()]);
  const aiOffered = AI_FEATURES.some((k) => (platform[k]?.status ?? 'off') !== 'off');
  return (
    <Page>
      <PageHeader
        title="Settings"
        description={`Details and branding for ${s.name}. Address: /institute/${s.slug}`}
      />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <InstituteSettingsForm
          botOn={recallEnabled()}
          tiers={aiOffered ? s.tiers : []}
          initial={{
            orgId: s.orgId,
            name: s.name,
            timeZone: s.timeZone,
            kind: s.settings.kind ?? '',
            aiMaxTier: s.aiMaxTier,
            botName: s.settings.botName ?? '',
          }}
        />
        <BrandingForm
          orgId={s.orgId}
          orgName={s.name}
          brandColor={s.brandColor}
          logoUrl={s.logoFileId ? `/api/files/${s.logoFileId}` : null}
        />
      </div>
      {ctx.role === 'platform_admin' && (
        <Card variant="soft">
          <CardBody className="text-small text-ink-2">
            You’re viewing this institute as a platform admin.
          </CardBody>
        </Card>
      )}
    </Page>
  );
}
