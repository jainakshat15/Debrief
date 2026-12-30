import 'server-only';
import { Suspense } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  Avatar,
  Button,
  Link,
  Page,
  SkeletonCard,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { getContributions } from '@/features/registry';
import { getTeacherContext } from '@/lib/context';
import { aiHelpersOn } from '@/lib/features/catalog';
import { loadTeacherAccount } from '../../server/account';

/** Tab key for a settings section id: "_platform.features" → "features", "notifications.preferences" → "notifications". */
export function sectionKey(id: string): string {
  const [module, name] = id.split('.');
  return module === '_platform' || module === 'recording' ? (name ?? id) : (module ?? id).replace(/^_/, '');
}

/**
 * /teach/settings: one tab per settings section contributed by effective modules (platform: profile, features,
 * AI, workspaces, account; features like notifications add their own).
 */
export async function TeacherSettingsPage({ section }: { section: string | null }) {
  const ctx = await getTeacherContext();
  const account = await loadTeacherAccount(ctx.userId);
  const sections = getContributions(ctx.features, 'settingsSections').filter(
    (s) => !s.needsAi || aiHelpersOn(ctx.features),
  );
  const loaded = await Promise.all(
    sections.map(async (s) => ({ ...s, key: sectionKey(s.id), Component: (await s.load()).default })),
  );
  const keys = loaded.map((s) => s.key);
  const initial = section && keys.includes(section) ? section : (keys[0] ?? 'profile');

  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar name={account.name} size="xl" decorative />
          <div className="grid min-w-0 gap-0.5">
            <p className="eyebrow">Settings</p>
            <h1 className="truncate text-h1">{account.name}</h1>
            <p className="text-small text-ink-2">
              {[
                account.title || 'Teacher',
                ctx.org.type === 'institute' ? ctx.org.name : null,
                account.exams.join(', ') || null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </div>
        <Button asChild variant="secondary" iconLeft={<RefreshCw />}>
          <Link href="/teach/onboarding?redo=1" variant="plain">
            Redo setup
          </Link>
        </Button>
      </div>
      <Tabs defaultValue={initial} syncWithUrl="section">
        <TabsList aria-label="Settings sections">
          {loaded.map((s) => (
            <TabsTrigger key={s.id} value={s.key}>
              {s.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {loaded.map(({ id, key, Component }) => (
          <TabsContent key={id} value={key} className="pt-5">
            <Suspense fallback={<SkeletonCard />}>
              <Component userId={ctx.userId} orgId={ctx.orgId} />
            </Suspense>
          </TabsContent>
        ))}
      </Tabs>
    </Page>
  );
}
