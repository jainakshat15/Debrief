import { Grid, Page, PageHeader, SkeletonCard, SkeletonTable, Stack } from '@/components/ui';

export function FormSkeleton({ title }: { title: string }) {
  return (
    <Page width="narrow">
      <PageHeader title={title} backHref="/teach/assignments" backLabel="All assignments" />
      <Stack gap="lg">
        <SkeletonCard label="Loading the form" />
        <SkeletonCard />
      </Stack>
    </Page>
  );
}

export function DetailSkeleton({ backHref = '/teach/assignments', backLabel = 'All assignments' }: { backHref?: string; backLabel?: string }) {
  return (
    <Page>
      <PageHeader title="Loading…" backHref={backHref} backLabel={backLabel} />
      <Grid cols="main">
        <SkeletonCard label="Loading" />
        <SkeletonCard />
      </Grid>
      <SkeletonTable rows={6} cols={5} />
    </Page>
  );
}
