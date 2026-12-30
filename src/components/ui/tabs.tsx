"use client";

import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Tabs as TabsPrimitive } from "radix-ui";
import { cn } from "./cn";

type TabsVariant = "underline" | "pill";
const VariantContext = createContext<TabsVariant>("underline");

export interface TabsProps extends Omit<ComponentProps<typeof TabsPrimitive.Root>, "dir"> {
  variant?: TabsVariant;
  /**
   * Keep the active tab in this search param (e.g. "tab") so it survives reloads and can be linked.
   * Uses useSearchParams; under Cache Components the tabs render with `defaultValue` until the
   * params are known (an internal Suspense boundary handles this).
   */
  syncWithUrl?: string;
}

function TabsBase({ variant = "underline", className, ...props }: Omit<TabsProps, "syncWithUrl">) {
  return (
    <VariantContext.Provider value={variant}>
      <TabsPrimitive.Root data-slot="tabs" data-variant={variant} className={cn("grid min-w-0 gap-4", className)} {...props} />
    </VariantContext.Provider>
  );
}

function UrlTabs({ syncWithUrl, value, defaultValue, onValueChange, ...props }: TabsProps & { syncWithUrl: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const fromUrl = params.get(syncWithUrl);
  const current = value ?? fromUrl ?? defaultValue;
  return (
    <TabsBase
      {...props}
      value={current}
      onValueChange={(next) => {
        const search = new URLSearchParams(params.toString());
        if (next === defaultValue) search.delete(syncWithUrl);
        else search.set(syncWithUrl, next);
        const qs = search.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
        onValueChange?.(next);
      }}
    />
  );
}

/** Tabs with underline (page sections) or pill (compact filters) look. Arrow keys move between tabs. */
export function Tabs({ syncWithUrl, ...props }: TabsProps) {
  if (!syncWithUrl) return <TabsBase {...props} />;
  return (
    <Suspense fallback={<TabsBase {...props} />}>
      <UrlTabs syncWithUrl={syncWithUrl} {...props} />
    </Suspense>
  );
}

/** Scrolls sideways on narrow screens with fading edges. */
export function TabsList({ className, children, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  const variant = useContext(VariantContext);
  const ref = useRef<HTMLDivElement | null>(null);
  const [fade, setFade] = useState<{ left: boolean; right: boolean }>({ left: false, right: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setFade((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Opened by a link on a narrow screen: the chosen tab may be out of sight.
    const active = el.querySelector<HTMLElement>('[data-state="active"]');
    const [tab, list] = [active?.getBoundingClientRect(), el.getBoundingClientRect()];
    if (tab && tab.right > list.right) el.scrollLeft += tab.left - list.left - (list.width - tab.width) / 2;
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // Triggers change size when fonts load or counts change; the list itself may not.
    for (const child of Array.from(el.children)) ro.observe(child);
    return () => ro.disconnect();
  }, [measure]);

  const mask =
    fade.left && fade.right
      ? "[mask-image:linear-gradient(to_right,transparent,#000_32px,#000_calc(100%_-_32px),transparent)]"
      : fade.right
        ? "[mask-image:linear-gradient(to_right,#000_calc(100%_-_32px),transparent)]"
        : fade.left
          ? "[mask-image:linear-gradient(to_left,#000_calc(100%_-_32px),transparent)]"
          : "";

  return (
    <TabsPrimitive.List
      ref={ref}
      data-slot="tabs-list"
      onScroll={measure}
      className={cn(
        "scrollbar-none flex min-w-0 snap-x snap-proximity overflow-x-auto",
        variant === "underline" ? "gap-1 border-b border-line" : "w-fit max-w-full gap-1 rounded-full bg-surface-2 p-[3px]",
        mask,
        className,
      )}
      {...props}
    >
      {children}
    </TabsPrimitive.List>
  );
}

export interface TabsTriggerProps extends ComponentProps<typeof TabsPrimitive.Trigger> {
  icon?: ReactNode;
  /** Small count after the label (e.g. items waiting). */
  count?: number;
}

export function TabsTrigger({ className, icon, count, children, ...props }: TabsTriggerProps) {
  const variant = useContext(VariantContext);
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "inline-flex shrink-0 snap-start items-center gap-2 whitespace-nowrap text-[0.875rem] font-semibold text-ink-2 transition-colors duration-(--motion-fast)",
        "hover:text-ink focus-visible:focus-ring-inset disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4",
        variant === "underline"
          ? "-mb-px h-10 border-b-2 border-transparent px-3 data-[state=active]:border-accent data-[state=active]:text-accent-ink max-md:min-h-11"
          : "h-8 rounded-full px-3.5 data-[state=active]:bg-surface data-[state=active]:text-ink data-[state=active]:shadow-xs max-md:min-h-10",
        className,
      )}
      {...props}
    >
      {icon}
      {children}
      {count !== undefined && (
        <span className="rounded-full bg-surface-2 px-1.5 text-caption font-semibold tabular text-ink-2 in-data-[state=active]:bg-accent-soft in-data-[state=active]:text-accent-ink">
          {count}
        </span>
      )}
    </TabsPrimitive.Trigger>
  );
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content data-slot="tabs-content" className={cn("min-w-0 outline-none focus-visible:focus-ring", className)} {...props} />;
}
