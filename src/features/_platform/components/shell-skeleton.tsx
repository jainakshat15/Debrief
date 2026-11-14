import { Skeleton, SkeletonPage } from '@/components/ui';

/** What the app frame looks like while the viewer and their workspace load. */
export function ShellSkeleton() {
  return (
    <div className="flex min-h-dvh bg-bg" aria-busy="true">
      <aside className="w-(--sidebar-w) shrink-0 border-r border-line bg-surface p-4 max-md:hidden">
        <Skeleton className="mb-6 h-7 w-28" />
        <Skeleton className="mb-5 h-12 w-full" />
        <div className="grid gap-3">
          {Array.from({ length: 7 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="h-(--topbar-h) border-b border-line bg-surface" />
        <main className="mx-auto w-full max-w-(--page-max) px-(--gutter) py-6">
          <SkeletonPage />
        </main>
      </div>
    </div>
  );
}
