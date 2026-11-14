import { Suspense } from 'react';
import { ShellSkeleton } from '@/features/_platform/components/shell-skeleton';
import { StudentShell } from '@/features/_platform/shell/student-shell';

export default function LearnLayout({ children }: LayoutProps<'/learn'>) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <StudentShell>{children}</StudentShell>
    </Suspense>
  );
}
