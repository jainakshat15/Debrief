import 'server-only';
import type { ComponentType, ReactNode } from 'react';
import { Card, CardBody } from '@/components/ui';
import type { TeacherContext } from '@/lib/context';
import { isNextControlFlowError } from '@/lib/errors';
import type { DashboardWidget, DashboardWidgetProps } from '@/lib/features/types';
import { logger } from '@/lib/logger';
import { ClassesToReviewCounter, WaitingForReplyCounter } from './fallback-counters';

/**
 * Renders one `dashboardWidgets` contribution with per-widget isolation:
 * - a server component is called directly so its result (or failure) can be inspected;
 * - a widget that returns null renders the dashboard's built-in fallback for well-known ids (counters whose
 *   owning feature hasn't shipped its own yet), else nothing;
 * - a widget that throws renders a small "couldn't load" tile instead of breaking the page.
 */
const FALLBACKS: Record<string, (ctx: TeacherContext) => Promise<ReactNode>> = {
  'summaries.classes-to-review': (ctx) => ClassesToReviewCounter({ ctx }),
  'messaging.waiting-for-reply': (ctx) => WaitingForReplyCounter({ ctx }),
};

export function hasFallback(id: string): boolean {
  return id in FALLBACKS;
}

type ServerWidget = (props: DashboardWidgetProps) => ReactNode | Promise<ReactNode>;

function isClientReference(c: unknown): boolean {
  return (
    typeof c === 'object' || typeof c === 'function'
      ? (c as { $$typeof?: symbol } | null)?.$$typeof === Symbol.for('react.client.reference')
      : false
  );
}

function isClassComponent(c: unknown): boolean {
  return typeof c === 'function' && Boolean((c as { prototype?: { isReactComponent?: unknown } }).prototype?.isReactComponent);
}

export async function renderWidget(
  widget: DashboardWidget & { module: string },
  ctx: TeacherContext,
): Promise<ReactNode> {
  const props: DashboardWidgetProps = { orgId: ctx.orgId, teacherId: ctx.userId };
  let node: ReactNode = null;
  try {
    const mod = await widget.load();
    const Component: ComponentType<DashboardWidgetProps> = mod.default;
    node =
      isClientReference(Component) || isClassComponent(Component) ? (
        <Component {...props} />
      ) : (
        await (Component as ServerWidget)(props)
      );
  } catch (error) {
    if (isNextControlFlowError(error)) throw error;
    logger.error({ widget: widget.id, err: error }, 'dashboard: widget failed');
    return <WidgetError kind={widget.kind} />;
  }
  if (node === null || node === undefined || node === false) {
    const fallback = FALLBACKS[widget.id];
    if (fallback) {
      try {
        return await fallback(ctx);
      } catch (error) {
        if (isNextControlFlowError(error)) throw error;
        logger.error({ widget: widget.id, err: error }, 'dashboard: fallback widget failed');
        return <WidgetError kind={widget.kind} />;
      }
    }
    return null;
  }
  return node;
}

function WidgetError({ kind }: { kind: 'counter' | 'panel' }) {
  return (
    <Card variant="flat" padding={kind === 'counter' ? 'sm' : 'md'} role="status">
      <CardBody>
        <p className="text-small text-ink-3">Couldn’t load this. Refresh the page to try again.</p>
      </CardBody>
    </Card>
  );
}
