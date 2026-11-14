import { Suspense } from 'react';
import { ShellSkeleton } from '@/features/_platform/components/shell-skeleton';
import { TeacherShell } from '@/features/_platform/shell/teacher-shell';

export default function TeachLayout({ children }: LayoutProps<'/teach'>) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <TeacherShell>{children}</TeacherShell>
    </Suspense>
  );
}
