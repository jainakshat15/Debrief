import { Suspense } from 'react';
import { ShellSkeleton } from '@/features/_platform/components/shell-skeleton';
import { InstituteShell } from '@/features/_platform/shell/institute-shell';

export default function InstituteLayout({ children, params }: LayoutProps<'/institute/[orgSlug]'>) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Frame params={params}>{children}</Frame>
    </Suspense>
  );
}

async function Frame({ params, children }: Pick<LayoutProps<'/institute/[orgSlug]'>, 'params' | 'children'>) {
  const { orgSlug } = await params;
  return <InstituteShell slug={orgSlug}>{children}</InstituteShell>;
}
