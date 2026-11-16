import type { DashboardWidgetProps } from '@/lib/features/types';
import { contextFor } from './components/panels';
import { ClassByClassPanel } from './components/insight-panels';

/** Dashboard panel "Class by class" (see docs/features/dashboard.md). */
export default async function Widget(props: DashboardWidgetProps) {
  const ctx = await contextFor(props);
  return ctx ? <ClassByClassPanel ctx={ctx} /> : null;
}
