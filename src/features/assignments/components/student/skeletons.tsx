import { Page, Skeleton, SkeletonCard, SkeletonList, SkeletonRegion, SkeletonTable } from '@/components/ui';

/** Loading states for the student assignment pages. */
export function StudentListSkeleton() {
  return (
    <Page>
      <SkeletonRegion label="Loading assignments">
        <div className="grid gap-2">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
      </SkeletonRegion>
      <SkeletonList rows={5} label="Loading assignments" />
    </Page>
  );
}

export function StudentDetailSkeleton() {
  return (
    <Page width="narrow">
      <Skeleton className="h-5 w-36" />
      <SkeletonCard label="Loading assignment" />
      <SkeletonCard label="Loading your submission" />
    </Page>
  );
}

export function StudentMarksSkeleton() {
  return (
    <Page>
      <SkeletonRegion label="Loading marks">
        <div className="grid gap-2">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
      </SkeletonRegion>
      <SkeletonTable rows={6} cols={5} label="Loading marks" />
    </Page>
  );
}
