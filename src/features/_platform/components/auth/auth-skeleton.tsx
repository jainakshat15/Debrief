import { Skeleton, SkeletonRegion, SkeletonText } from '@/components/ui';
import { BrandLogo } from '@/components/shell';

/** Sign-in and sign-up while we find out whether the person is signed in already (then they never see a form). */
export function AuthSkeleton() {
  return (
    <div className="flex min-h-dvh flex-col items-center bg-bg px-4 py-10 max-sm:py-6">
      <BrandLogo className="mb-8 text-[1.35rem] max-sm:mb-6" />
      <SkeletonRegion
        label="Opening Debrief"
        className="grid w-full max-w-[420px] gap-6 rounded-lg border border-line bg-surface p-8 max-sm:p-5"
      >
        <Skeleton className="mx-auto h-7 w-40" />
        <SkeletonText lines={5} />
        <Skeleton className="h-(--control-h) w-full" />
      </SkeletonRegion>
    </div>
  );
}
