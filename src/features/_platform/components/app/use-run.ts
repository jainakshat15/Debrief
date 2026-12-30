'use client';

import { toast } from '@/components/ui/toast';

export type Run = (work: Promise<unknown>) => Promise<void>;

/** Tells the app something, shows what went wrong if it did, and updates the page right away. */
export function makeRun(refresh: () => void): Run {
  return async (work) => {
    try {
      await work;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'That didn’t work.');
    }
    refresh();
  };
}
