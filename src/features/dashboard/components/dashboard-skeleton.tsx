import { Grid, Page, Skeleton, SkeletonCard, SkeletonRegion, StatGrid } from '@/components/ui';

/** Loading state for /teach: header, four tiles and the two columns. */
export function DashboardSkeleton() {
  return (
    <Page>
      <SkeletonRegion label="Loading your dashboard">
        <div className="grid gap-2">
          <Skeleton className="h-3 w-40" />
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-4 w-56" />
        </div>
        <StatGrid className="mt-6">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </StatGrid>
        <Grid cols="main" gap="lg" className="mt-6">
          <SkeletonCard />
          <SkeletonCard />
        </Grid>
      </SkeletonRegion>
    </Page>
  );
}
