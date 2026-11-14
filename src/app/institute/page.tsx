import { connection } from 'next/server';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { Building2, Plus } from 'lucide-react';
import { AuthLayout } from '@/components/shell';
import { Button, Link, List, ListItem, SkeletonText } from '@/components/ui';
import { getOptionalViewer } from '@/lib/context';

export const metadata: Metadata = { title: 'Your institutes' };

export default function InstitutesPage() {
  return (
    <AuthLayout title="Your institutes" description="Open the console of an institute you own or run.">
      <Suspense fallback={<SkeletonText lines={4} />}>
        <InstituteList />
      </Suspense>
    </AuthLayout>
  );
}

async function InstituteList() {
  // Request-time only: never prerender a session read.
  await connection();
  const viewer = await getOptionalViewer();
  if (!viewer) redirect('/sign-in?next=%2Finstitute');
  const runs = viewer.memberships.filter(
    (m) => m.orgType === 'institute' && (m.roles.includes('owner') || m.roles.includes('admin')),
  );
  if (runs.length === 1 && runs[0]) redirect(`/institute/${runs[0].orgSlug}`);
  return (
    <div className="grid gap-4">
      {runs.length ? (
        <List variant="card">
          {runs.map((m) => (
            <ListItem
              key={m.orgId}
              leading={<Building2 aria-hidden className="size-5 text-ink-3" />}
              title={m.orgName}
              description={m.roles.includes('owner') ? 'Owner' : 'Admin'}
              href={`/institute/${m.orgSlug}`}
            />
          ))}
        </List>
      ) : (
        <p className="text-center text-ink-2">You don’t run an institute yet.</p>
      )}
      <Button asChild variant="primary" iconLeft={<Plus />} fullWidth>
        <Link href="/institute/new" variant="plain">
          Create an institute
        </Link>
      </Button>
    </div>
  );
}
