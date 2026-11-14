import type { DashboardWidgetProps } from '@/lib/features/types';
import { TodayPanel, contextFor } from './components/panels';

/** Dashboard panel (see docs/features/dashboard.md). */
export default async function Widget(props: DashboardWidgetProps) {
  const ctx = await contextFor(props);
  return ctx ? <TodayPanel ctx={ctx} /> : null;
}
