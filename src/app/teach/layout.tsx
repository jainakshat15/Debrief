import { Suspense } from 'react';
import { ShellSkeleton } from '@/features/_platform/components/shell-skeleton';
import { TeacherShell } from '@/features/_platform/shell/teacher-shell';

/** A model on the teacher's computer may need minutes for one answer. */
export const maxDuration = 300;

export default function TeachLayout({ children }: LayoutProps<'/teach'>) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <TeacherShell>{children}</TeacherShell>
    </Suspense>
  );
}
