import type { DashboardWidgetProps } from '@/lib/features/types';
import { WeakTopicsPanel, contextFor } from './components/panels';

/** Dashboard panel (see docs/features/dashboard.md). */
export default async function Widget(props: DashboardWidgetProps) {
  const ctx = await contextFor(props);
  return ctx ? <WeakTopicsPanel ctx={ctx} /> : null;
}
