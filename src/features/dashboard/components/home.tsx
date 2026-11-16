import 'server-only';
import { connection } from 'next/server';
import { CalendarDays, Plus } from 'lucide-react';
import { notFound, redirect } from 'next/navigation';
import { getContributions, getNav } from '@/features/registry';
import {
  Button,
  Card,
  CardBody,
  Cluster,
  EmptyState,
  Grid,
  Link,
  List,
  ListItem,
  Page,
  PageHeader,
  Stack,
  StatGrid,
} from '@/components/ui';
import { getTeacherContext, type TeacherContext } from '@/lib/context';
import { isAppError } from '@/lib/errors';
import { isEnabled } from '@/lib/features';
import { greeting, homeStatus } from '../server/home';
import { renderWidget } from './widget-slot';

/** Panels below the columns that always take the full width (prototype: Usage · last 30 days). */
const FULL_WIDTH_PANELS = new Set(['dashboard.usage']);

/**
 * Which of the panels below the columns span both columns: the full-width ones, and any panel that would otherwise
 * sit alone in its row (e.g. "How your batches are doing" when "Class by class" is hidden). Pairs fill rows in order
 * (By batch + Class by class, Topics + Syllabus, as in the prototype).
 */
export function belowSpans(ids: string[]): boolean[] {
  const out: boolean[] = [];
  let i = 0;
  while (i < ids.length) {
    const id = ids[i]!;
    const next = ids[i + 1];
    if (FULL_WIDTH_PANELS.has(id) || next === undefined || FULL_WIDTH_PANELS.has(next)) {
      out.push(true);
      i += 1;
    } else {
      out.push(false, false);
      i += 2;
    }
  }
  return out;
}

/** Teacher home (/teach): the dashboard when `dashboard` is on, otherwise a plain list of links. */
export async function TeacherHome() {
  let ctx: TeacherContext;
  try {
    // Request-time only: never touch the session while prerendering.
    await connection();
    ctx = await getTeacherContext();
  } catch (error) {
    if (isAppError(error) && error.code === 'UNAUTHENTICATED') redirect('/sign-in?next=%2Fteach');
    if (isAppError(error) && error.code === 'FORBIDDEN') redirect('/teach/onboarding');
    if (isAppError(error) && error.code === 'NOT_FOUND') notFound();
    throw error;
  }
  if (!isEnabled(ctx, 'dashboard')) return <LinksHome ctx={ctx} />;
  return <Dashboard ctx={ctx} />;
}

function LinksHome({ ctx }: { ctx: TeacherContext }) {
  const items = getNav('teacher', ctx.features).filter((i) => i.href !== '/teach');
  return (
    <Page width="narrow">
      <PageHeader title={`Welcome, ${ctx.viewer.name.split(' ')[0] ?? ctx.viewer.name}`} description="Where would you like to go?" />
      <Card>
        <CardBody>
          {items.length ? (
            <List>
              {items.map((i) => (
                <ListItem key={i.id} title={i.label} href={i.href} />
              ))}
            </List>
          ) : (
            <EmptyState
              title="No features turned on yet"
              description="Pick the features you want in your settings."
              action={
                <Button asChild variant="primary">
                  <Link href="/teach/settings?section=features" variant="plain">
                    Choose features
                  </Link>
                </Button>
              }
            />
          )}
          <p className="mt-4 text-small text-ink-3">
            Turn on the teacher dashboard in{' '}
            <Link href="/teach/settings?section=features">your feature settings</Link> to see work to grade, classes
            to review and students falling behind here.
          </p>
        </CardBody>
      </Card>
    </Page>
  );
}

async function Dashboard({ ctx }: { ctx: TeacherContext }) {
  const widgets = getContributions(ctx.features, 'dashboardWidgets');
  const counters = widgets.filter((w) => w.kind === 'counter');
  const panels = widgets.filter((w) => w.kind === 'panel');
  const now = new Date();
  const [counterNodes, panelNodes, status] = await Promise.all([
    Promise.all(counters.map((w) => renderWidget(w, ctx))),
    Promise.all(panels.map(async (w) => ({ order: w.order, id: w.id, node: await renderWidget(w, ctx) }))),
    homeStatus(ctx, now),
  ]);
  const shown = (list: typeof panelNodes, from: number, to: number) =>
    list.filter((p) => p.order >= from && p.order < to && p.node !== null && p.node !== undefined);
  const main = shown(panelNodes, -Infinity, 50);
  const side = shown(panelNodes, 50, 100);
  const below = shown(panelNodes, 100, Infinity);
  const tiles = counterNodes
    .map((node, i) => ({ node, id: counters[i]?.id ?? String(i) }))
    .filter((t) => t.node !== null && t.node !== undefined);
  const scheduling = isEnabled(ctx, 'scheduling');
  return (
    <Page>
      <PageHeader
        eyebrow={new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: ctx.timeZone }).format(now)}
        title={`${greeting(now, ctx.timeZone)}, ${ctx.viewer.name.split(' ')[0] ?? ctx.viewer.name}`}
        description={status}
        actions={
          scheduling ? (
            <Cluster gap="sm">
              <Button asChild iconLeft={<CalendarDays aria-hidden />}>
                <Link href="/teach/calendar" variant="plain">
                  Open calendar
                </Link>
              </Button>
              <Button asChild variant="primary" iconLeft={<Plus aria-hidden />}>
                <Link href="/teach/classes?new=1" variant="plain">
                  Schedule a class
                </Link>
              </Button>
            </Cluster>
          ) : undefined
        }
      />
      {tiles.length ? (
        <StatGrid aria-label="What needs you" className="lg:grid-cols-4">
          {tiles.map((t) => (
            <div key={t.id} className="contents">
              {t.node}
            </div>
          ))}
        </StatGrid>
      ) : null}
      {main.length || side.length ? (
        <Grid cols={side.length && main.length ? 'main' : 1} gap="lg" align="start">
          {main.length ? (
            <Stack gap="lg">
              {main.map((p) => (
                <div key={p.id}>{p.node}</div>
              ))}
            </Stack>
          ) : null}
          {side.length ? (
            <Stack gap="lg">
              {side.map((p) => (
                <div key={p.id}>{p.node}</div>
              ))}
            </Stack>
          ) : null}
        </Grid>
      ) : null}
      {below.length ? (
        <Grid cols={2} gap="lg" align="start">
          {belowSpans(below.map((p) => p.id)).map((full, i) => {
            const p = below[i]!;
            return (
              <div key={p.id} className={full ? 'md:col-span-2' : undefined}>
                {p.node}
              </div>
            );
          })}
        </Grid>
      ) : null}
      {!tiles.length && !main.length && !side.length && !below.length ? (
        <EmptyState title="Nothing to show yet" description="Turn on more features to fill your dashboard." />
      ) : null}
    </Page>
  );
}
