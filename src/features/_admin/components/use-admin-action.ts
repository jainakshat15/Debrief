'use client';

import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import type { PublicError } from '@/lib/errors';
import type { ActionResult } from '@/lib/result';

/**
 * `useAction` with the admin console's defaults: a success toast (text or function of the result) and an error toast
 * with the server's message. Actions revalidate their pages, so the UI refreshes on its own.
 */
export function useAdminAction<I, O>(
  action: (input: I | FormData) => Promise<ActionResult<O>>,
  options: {
    success?: string | ((data: O, input: I) => string);
    onSuccess?: (data: O, input: I) => void;
    onError?: (error: PublicError, input: I) => void;
    /** Don't toast errors (the caller shows them inline). */
    quietErrors?: boolean;
  } = {},
) {
  return useAction<I, O>(action, {
    onSuccess: (data, input) => {
      if (options.success)
        toast.success(typeof options.success === 'function' ? options.success(data, input) : options.success);
      options.onSuccess?.(data, input);
    },
    onError: (error, input) => {
      if (!options.quietErrors) toast.error(error.message);
      options.onError?.(error, input);
    },
  });
}
