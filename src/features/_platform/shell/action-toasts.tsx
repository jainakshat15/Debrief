'use client';

import type { ReactNode } from 'react';
import { toast } from '@/components/ui/toast';
import { ActionEventsProvider } from '@/lib/actions/use-action';

/** Global failure toast for every `useAction` call inside the shells (call sites can override or silence it). */
export function ActionToasts({ children }: { children: ReactNode }) {
  return (
    <ActionEventsProvider
      onError={(error) =>
        toast.error(error.message || 'Something went wrong', {
          description: error.code === 'INTERNAL' ? 'Try again in a moment.' : undefined,
        })
      }
    >
      {children}
    </ActionEventsProvider>
  );
}
