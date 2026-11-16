import type { DashboardWidgetProps } from '@/lib/features/types';
import { contextFor } from './components/panels';
import { UsagePanel } from './components/insight-panels';

/** Dashboard panel "Usage · last 30 days" (see docs/features/dashboard.md). */
export default async function Widget(props: DashboardWidgetProps) {
  const ctx = await contextFor(props);
  return ctx ? <UsagePanel ctx={ctx} /> : null;
}
