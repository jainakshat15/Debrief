'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useTransition } from 'react';
import { Pagination } from '@/components/ui/pagination';

/** Reads and updates search params (filters live in the URL so pages are shareable and server-rendered). */
export function useUrlState() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const hrefWith = useCallback(
    (patch: Record<string, string | null | undefined>, resetPage = true) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === undefined || v === '') next.delete(k);
        else next.set(k, v);
      }
      if (resetPage && !('page' in patch)) next.delete('page');
      const qs = next.toString();
      return qs ? `${pathname}?${qs}` : pathname;
    },
    [params, pathname],
  );

  const set = useCallback(
    (patch: Record<string, string | null | undefined>, resetPage = true) => {
      startTransition(() => router.replace(hrefWith(patch, resetPage), { scroll: false }));
    },
    [hrefWith, router],
  );

  return { params, set, hrefWith, isPending, get: (k: string) => params.get(k) ?? '' };
}

/** Link-mode pagination that keeps the other search params. */
export function UrlPagination({
  page,
  pageCount,
  label,
}: {
  page: number;
  pageCount: number;
  label?: string;
}) {
  const { hrefWith } = useUrlState();
  return (
    <Pagination
      page={page}
      pageCount={pageCount}
      label={label}
      getHref={(p) => hrefWith({ page: p === 1 ? null : String(p) }, false)}
    />
  );
}
