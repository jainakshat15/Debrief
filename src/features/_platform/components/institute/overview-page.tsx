import 'server-only';
import { GraduationCap, Layers, ToggleLeft, Users } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, Link, Page, PageHeader, Stat, StatGrid } from '@/components/ui';
import { getInstituteContext } from '@/lib/context';
import { instituteOverview, listInstituteMembers } from '../../server/institutes';
import { listInstituteInvites } from '../../server/invites';

export async function InstituteOverviewPage({ slug }: { slug: string }) {
  const ctx = await getInstituteContext(slug);
  const [o, members, invites] = await Promise.all([
    instituteOverview(ctx),
    listInstituteMembers(ctx),
    listInstituteInvites(ctx.orgId),
  ]);
  const base = `/institute/${ctx.org.slug}`;
  return (
    <Page>
      <PageHeader
        eyebrow="Institute console"
        title={ctx.org.name}
        description="Your teachers, students, the features teachers here may use, and how the institute looks."
        actions={
          <Button asChild variant="primary" iconLeft={<Users />}>
            <Link href={`${base}/teachers`} variant="plain">
              Invite teachers
            </Link>
          </Button>
        }
      />
      <StatGrid>
        <Stat
          label="Teachers"
          value={o.teachers}
          icon={<Users />}
          href={`${base}/teachers`}
          hint={`${o.admins} owner or admin${o.admins === 1 ? '' : 's'}`}
          info="People with the teacher role here."
        />
        <Stat
          label="Students"
          value={o.students}
          icon={<GraduationCap />}
          href={`${base}/students`}
          hint={`${o.joinedStudents} joined the student portal`}
          info="Everyone on a roster in this institute, with or without an account."
        />
        <Stat
          label="Batches"
          value={o.batches}
          icon={<Layers />}
          info="Active batches across all teachers here."
        />
        <Stat
          label="Features blocked"
          value={o.blockedFeatures}
          icon={<ToggleLeft />}
          href={`${base}/features`}
          tone={o.blockedFeatures ? 'warning' : undefined}
          info="Features teachers can’t use in this institute’s classes. Change it on the Features page."
        />
      </StatGrid>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Teachers"
            actions={
              <Button asChild size="sm" variant="ghost">
                <Link href={`${base}/teachers`} variant="plain">
                  Manage
                </Link>
              </Button>
            }
          />
          <CardBody className="grid gap-2 pt-0">
            {members.slice(0, 6).map((m) => (
              <p key={m.userId} className="flex justify-between gap-3 text-small">
                <span className="truncate text-ink">{m.name}</span>
                <span className="shrink-0 text-ink-3">
                  {m.batchCount} batch{m.batchCount === 1 ? '' : 'es'}
                </span>
              </p>
            ))}
            {invites.length > 0 && (
              <p className="text-small text-ink-3">
                {invites.length} invite{invites.length === 1 ? '' : 's'} waiting to be accepted
              </p>
            )}
          </CardBody>
        </Card>
        <Card variant="soft">
          <CardHeader
            title="Make it yours"
            description="Add your logo and colour. Teachers and students see it across Debrief."
          />
          <CardBody className="pt-0">
            <Button asChild variant="secondary">
              <Link href={`${base}/settings`} variant="plain">
                Branding and settings
              </Link>
            </Button>
          </CardBody>
        </Card>
      </div>
    </Page>
  );
}
