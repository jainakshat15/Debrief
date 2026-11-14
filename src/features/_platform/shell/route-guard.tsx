'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Button, FeatureOffState, Link } from '@/components/ui';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureKey } from '@/lib/features/keys';
import { matchRouteFeature, type RouteFeatureTable } from '../route-match';

export interface RouteGuardProps {
  table: RouteFeatureTable;
  /** Effective features of the viewer (teacher: in the active workspace; student: union of their teachers). */
  features: readonly FeatureKey[];
  /** Teacher only: features they could turn on themselves (else the copy says it isn't available here). */
  available?: readonly FeatureKey[];
  audience: 'teacher' | 'student';
  children: ReactNode;
}

/**
 * Shows "X isn't turned on" instead of a page whose feature is off for the viewer. Pages still check the feature
 * on the server (requireFeature / defineAction); this keeps the shell consistent for every route, including pages
 * other features add later.
 */
export function RouteGuard({ table, features, available = [], audience, children }: RouteGuardProps) {
  const pathname = usePathname();
  const feature = pathname ? matchRouteFeature(table, pathname) : null;
  if (!feature || features.includes(feature)) return <>{children}</>;
  const name = FEATURE_CATALOG[feature].name;
  if (audience === 'student') {
    return (
      <FeatureOffState
        titleAs="h1"
        feature={name}
        action={
          <Button asChild variant="secondary">
            <Link href="/learn" variant="plain">
              Go to home
            </Link>
          </Button>
        }
        description="None of your teachers use this yet. Ask your teacher if you need it."
      />
    );
  }
  const canTurnOn = available.includes(feature);
  return (
    <FeatureOffState
      titleAs="h1"
      feature={name}
      description={
        canTurnOn
          ? 'Turn it on in Settings → Features to use it here. Your data is kept while it’s off.'
          : 'It isn’t available in this workspace right now. Your data is kept.'
      }
      action={
        canTurnOn ? (
          <Button asChild variant="primary">
            <Link href="/teach/settings?section=features" variant="plain">
              Open feature settings
            </Link>
          </Button>
        ) : (
          <Button asChild variant="secondary">
            <Link href="/teach" variant="plain">
              Go to dashboard
            </Link>
          </Button>
        )
      }
    />
  );
}
