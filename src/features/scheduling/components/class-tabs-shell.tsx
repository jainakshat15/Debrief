'use client';

import { useState, useTransition, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { SkeletonCard, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui';

/**
 * The class page tab bar. Tabs come from the registry (server side); only the active tab's content is rendered
 * by the server, so switching tabs updates `?tab=` and the server streams the new tab in.
 */
export function ClassTabsShell({
  tabs,
  active,
  defaultSlug,
  children,
}: {
  tabs: { slug: string; label: string }[];
  active: string;
  defaultSlug: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [selected, setSelected] = useState(active);
  const [seenActive, setSeenActive] = useState(active);
  if (seenActive !== active) {
    setSeenActive(active);
    setSelected(active);
  }
  const [, startTransition] = useTransition();
  return (
    <Tabs
      value={selected}
      onValueChange={(slug) => {
        setSelected(slug);
        startTransition(() => {
          router.replace(slug === defaultSlug ? pathname : `${pathname}?tab=${encodeURIComponent(slug)}`, {
            scroll: false,
          });
        });
      }}
    >
      <TabsList aria-label="Class sections">
        {tabs.map((t) => (
          <TabsTrigger key={t.slug} value={t.slug}>
            {t.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {tabs.map((t) => (
        <TabsContent key={t.slug} value={t.slug} className="min-w-0">
          {t.slug === selected ? (
            selected === active ? (
              children
            ) : (
              <SkeletonCard label={`Loading ${t.label}`} />
            )
          ) : null}
        </TabsContent>
      ))}
    </Tabs>
  );
}
