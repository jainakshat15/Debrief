/**
 * Per-person notification delivery (pure, isomorphic). People choose per type ("assignments.submitted") or for a
 * whole feature (`type` = the feature key, "assignments"); the most specific row wins, then the caller's defaults.
 */

export interface Delivery {
  inApp: boolean;
  email: boolean;
}

export interface DeliveryPreference {
  type: string;
  inApp: boolean;
  email: boolean;
}

export function resolveDeliveryPreference(
  rows: readonly DeliveryPreference[],
  type: string,
  feature: string,
  defaults: Delivery,
): Delivery {
  const exact = rows.find((r) => r.type === type);
  if (exact) return { inApp: exact.inApp, email: exact.email };
  const byFeature = rows.find((r) => r.type === feature);
  if (byFeature) return { inApp: byFeature.inApp, email: byFeature.email };
  return defaults;
}
