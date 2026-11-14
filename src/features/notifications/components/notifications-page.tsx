import 'server-only';
import { Page, SkeletonList, SkeletonRegion, Skeleton } from '@/components/ui';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { startOfDayInZone } from '@/lib/dates';
import { featureDisabled } from '@/lib/errors';
import type { FeatureKey } from '@/lib/features/keys';
import { logger } from '@/lib/logger';
import { guardPage } from '@/features/student_portal/components/guard';
import { typesFor } from '../catalog';
import { ensureDigestScheduled } from '../jobs';
import { listInbox } from '../server/inbox';
import { loadPreferences, resolveDelivery } from '../server/preferences';
import { NotificationsCenter } from './notifications-center';
import { PreferencesForm, type PreferenceLine } from './preferences-form';

/** Preference rows for the types this person can receive (only features that are on for them). */
export async function preferenceLines(
  userId: string,
  audience: 'teacher' | 'student',
  features: ReadonlySet<FeatureKey>,
): Promise<{ lines: PreferenceLine[]; dailyDigest: boolean }> {
  const { rows, dailyDigest } = await loadPreferences(userId);
  const lines = typesFor(audience)
    .filter((t) => features.has(t.feature))
    .map((t) => ({ type: t.type, label: t.label, ...resolveDelivery(rows, t.type, t.feature) }));
  return { lines, dailyDigest };
}

/** Server body of /teach/notifications and /learn/notifications. */
export async function NotificationsPage({ audience }: { audience: 'teacher' | 'student' }) {
  const base = audience === 'teacher' ? '/teach/notifications' : '/learn/notifications';
  return guardPage(audience, base, async () => {
    const ctx = audience === 'teacher' ? await getTeacherContext() : await getStudentContext();
    if (!ctx.features.has('notifications')) throw featureDisabled('notifications');
    const [inbox, prefs] = await Promise.all([
      listInbox(ctx.userId, { limit: 300 }),
      preferenceLines(ctx.userId, audience, ctx.features),
    ]);
    if (prefs.dailyDigest) {
      await ensureDigestScheduled().catch((err: unknown) => logger.warn({ err }, 'notifications: digest scheduling failed'));
    }
    return (
      <Page>
        <NotificationsCenter
          audience={audience}
          timeZone={ctx.timeZone}
          items={inbox.items}
          dismissed={inbox.dismissed}
          todayStart={startOfDayInZone(new Date(), ctx.timeZone).toISOString()}
        />
        <PreferencesForm lines={prefs.lines} dailyDigest={prefs.dailyDigest} />
      </Page>
    );
  });
}

export function NotificationsSkeleton() {
  return (
    <Page>
      <SkeletonRegion label="Loading notifications">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-4 w-80" />
        <Skeleton className="h-10 w-full" />
      </SkeletonRegion>
      <SkeletonList rows={6} />
    </Page>
  );
}
