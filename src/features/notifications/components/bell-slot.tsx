import 'server-only';
import { connection } from 'next/server';
import { getOptionalViewer, getStudentContext, getTeacherContext } from '@/lib/context';
import { isAppError } from '@/lib/errors';
import { bellSnapshot } from '../server/inbox';
import { NotificationBellLive } from './bell';

/**
 * The shell's notifications slot (server component). Renders nothing when the viewer is signed out or
 * `notifications` is off for them (teachers: in the active workspace; students: for all of their teachers).
 *
 *   <AppShell notifications={<Suspense><NotificationsBell audience="teacher" /></Suspense>} … />
 */
export async function NotificationsBell({ audience }: { audience: 'teacher' | 'student' }) {
  await connection();
  const viewer = await getOptionalViewer();
  if (!viewer) return null;
  try {
    const ctx = audience === 'teacher' ? await getTeacherContext() : await getStudentContext();
    if (!ctx.features.has('notifications')) return null;
  } catch (error) {
    if (isAppError(error)) return null;
    throw error;
  }
  const snapshot = await bellSnapshot(viewer.userId);
  return (
    <NotificationBellLive
      initial={snapshot}
      pageHref={audience === 'teacher' ? '/teach/notifications' : '/learn/notifications'}
    />
  );
}
