import 'server-only';
import { connection } from 'next/server';
import { CalendarClock, CircleSlash, Link2Off, UserCheck } from 'lucide-react';
import { AuthLayout } from '@/components/shell';
import { Alert, Avatar, Button, DescriptionList, EmptyState, Link } from '@/components/ui';
import { getOptionalViewer } from '@/lib/context';
import { formatDate } from '@/lib/dates';
import { alreadyAccepted, lookupInvite, type InviteStatus } from '../../server/invites';
import { normaliseInviteInput } from '../../server/tokens';
import { AcceptInviteButton, SwitchAccountButton } from './accept-invite';

const BAD_STATES: Record<
  Exclude<InviteStatus, 'valid'>,
  { title: string; description: string; icon: React.ReactNode }
> = {
  not_found: {
    title: 'This invite link isn’t valid',
    description: 'Check that you copied the whole link, or ask your teacher for a new one.',
    icon: <Link2Off />,
  },
  expired: {
    title: 'This invite has expired',
    description:
      'Invite links stop working after a while. Ask for a new link and you’ll be in straight away.',
    icon: <CalendarClock />,
  },
  revoked: {
    title: 'This invite was cancelled',
    description: 'The person who sent it turned it off. Ask them for a new link if you still need to join.',
    icon: <CircleSlash />,
  },
  used: {
    title: 'This invite has already been used',
    description: 'Each email invite works once. If you accepted it already, sign in to continue.',
    icon: <UserCheck />,
  },
};

export async function InviteContent({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token: raw } = await params;
  const token = normaliseInviteInput(raw);
  const [details, viewer] = await Promise.all([
    token ? lookupInvite(token) : Promise.resolve(null),
    getOptionalViewer(),
  ]);
  const status: InviteStatus = details?.status ?? 'not_found';
  const here = `/invite/${token ?? raw}`;

  if (!details || !token || status !== 'valid') {
    const bad = BAD_STATES[status === 'valid' ? 'not_found' : status];
    return (
      <AuthLayout
        title="Your invite"
        orgName={details?.orgName ?? undefined}
        brandColor={details?.brandColor}
      >
        <EmptyState
          icon={bad.icon}
          title={bad.title}
          description={bad.description}
          action={
            <Button asChild variant="primary">
              <Link href={viewer ? '/continue' : '/sign-in'} variant="plain">
                {viewer ? 'Go to Debrief' : 'Sign in'}
              </Link>
            </Button>
          }
        />
      </AuthLayout>
    );
  }

  const isBatch = details.kind === 'batch';
  const target = isBatch ? (details.batchName ?? 'the batch') : (details.orgName ?? 'the institute');
  const roleWord =
    details.role === 'admin' ? 'an admin' : details.role === 'teacher' ? 'a teacher' : 'a student';
  const title = isBatch ? `Join ${target}` : `Join ${details.orgName ?? 'the institute'}`;
  const description = (
    <span className="inline-flex flex-wrap items-center justify-center gap-1.5">
      <Avatar name={details.inviterName ?? 'Debrief'} size="xs" decorative />
      <span>
        <strong className="text-ink">{details.inviterName}</strong> invited you
        {isBatch ? ` to ${target} at ${details.orgName}` : ` as ${roleWord}`}.
      </span>
    </span>
  );

  const facts = [
    { term: isBatch ? 'Batch' : 'Institute', description: target },
    ...(isBatch
      ? [{ term: 'Workspace', description: details.orgName ?? '' }]
      : [{ term: 'Role', description: roleWord.replace(/^an? /, '') }]),
    ...(details.email ? [{ term: 'Sent to', description: details.email }] : []),
    ...(details.expiresAt ? [{ term: 'Link works until', description: formatDate(details.expiresAt) }] : []),
  ];

  let body: React.ReactNode;
  if (!viewer) {
    const signUpHref = `/sign-up?invite=${token}`;
    body = (
      <div className="grid gap-3">
        <Button asChild variant="primary" size="lg" fullWidth>
          <Link href={signUpHref} variant="plain">
            Create an account to join
          </Link>
        </Button>
        <Button asChild variant="secondary" fullWidth>
          <Link href={`/sign-in?next=${encodeURIComponent(here)}`} variant="plain">
            I already have an account
          </Link>
        </Button>
      </div>
    );
  } else if (details.email && details.email.toLowerCase() !== viewer.email.toLowerCase()) {
    body = (
      <div className="grid gap-3">
        <Alert tone="warning" title="This invite is for another email">
          It was sent to <strong>{details.email}</strong>, but you’re signed in as{' '}
          <strong>{viewer.email}</strong>. Sign in with {details.email} to accept it.
        </Alert>
        <SwitchAccountButton returnTo={here} label={`Sign in as ${details.email}`} />
      </div>
    );
  } else if (await alreadyAccepted(viewer, details)) {
    body = (
      <div className="grid gap-3">
        <Alert tone="success" title={`You’re already in ${target}`}>
          Nothing more to do here.
        </Alert>
        <Button asChild variant="primary" fullWidth>
          <Link
            href={isBatch ? '/learn' : details.role === 'admin' ? `/institute/${details.orgSlug}` : '/teach'}
            variant="plain"
          >
            {isBatch ? 'Open my classes' : 'Open Debrief'}
          </Link>
        </Button>
      </div>
    );
  } else {
    body = (
      <div className="grid gap-3">
        <p className="text-center text-small text-ink-2">
          Signed in as <strong className="text-ink">{viewer.email}</strong>
        </p>
        <AcceptInviteButton
          token={token}
          label={isBatch ? `Join ${target}` : `Join as ${roleWord.replace(/^an? /, '')}`}
        />
        <SwitchAccountButton returnTo={here} />
      </div>
    );
  }

  return (
    <AuthLayout
      title={title}
      description={description}
      orgName={details.orgName ?? undefined}
      brandColor={details.brandColor}
      size="md"
    >
      <div className="grid gap-5">
        {details.message && (
          <blockquote className="rounded-sm border-l-4 border-accent bg-accent-soft px-4 py-3 text-ink">
            “{details.message}”
          </blockquote>
        )}
        <DescriptionList items={facts} />
        {isBatch && (
          <p className="text-small text-ink-2">
            You’ll see your classes, recordings, notes and work for this batch in one place.
          </p>
        )}
        {body}
      </div>
    </AuthLayout>
  );
}
