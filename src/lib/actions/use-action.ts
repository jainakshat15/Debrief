'use client';

import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from 'react';
import type { FieldErrors, PublicError } from '@/lib/errors';
import type { ActionResult } from '@/lib/result';

/**
 * Client hook for actions built with `defineAction`:
 *
 *   const save = useAction(saveQuiz, { onSuccess: () => toast.success('Quiz saved') });
 *   <Button loading={save.isPending} onClick={() => save.execute(values)}>Save quiz</Button>
 *   <FormField error={save.fieldErrors?.title} … />
 *
 * Global hook-in point: wrap the app in <ActionEventsProvider onError={(e) => toast.error(e.message)}> so every
 * failed action toasts unless the call site passes its own `onError` (or `silent: true`).
 */

export interface ActionEvents {
  onError?: (error: PublicError) => void;
  onSuccess?: (actionName?: string) => void;
}

const ActionEventsContext = createContext<ActionEvents>({});

export function ActionEventsProvider({ children, ...events }: ActionEvents & { children: ReactNode }) {
  return createElement(ActionEventsContext, { value: events }, children);
}

export interface UseActionOptions<I, O> {
  onSuccess?: (data: O, input: I) => void;
  /** Overrides the provider's onError for this action. */
  onError?: (error: PublicError, input: I) => void;
  /** Don't call the provider's global handlers. */
  silent?: boolean;
}

export interface UseActionReturn<I, O> {
  /** Runs the action; resolves with the result (never rejects). */
  execute: (input: I) => Promise<ActionResult<O>>;
  isPending: boolean;
  result: ActionResult<O> | null;
  data: O | undefined;
  error: PublicError | undefined;
  /** Field errors keyed by dot path, ready to map into a form. */
  fieldErrors: FieldErrors | undefined;
  reset: () => void;
}

const NETWORK_ERROR: PublicError = {
  code: 'EXTERNAL_SERVICE',
  message: "We couldn't reach the server. Check your connection and try again.",
};

export function useAction<I, O>(
  action: (input: I) => Promise<ActionResult<O>>,
  options: UseActionOptions<I, O> = {},
): UseActionReturn<I, O> {
  const globalEvents = useContext(ActionEventsContext);
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult<O> | null>(null);
  const optionsRef = useRef(options);
  const eventsRef = useRef(globalEvents);
  useEffect(() => {
    optionsRef.current = options;
    eventsRef.current = globalEvents;
  });

  const execute = useCallback(
    (input: I) =>
      new Promise<ActionResult<O>>((resolve) => {
        startTransition(async () => {
          let r: ActionResult<O>;
          try {
            r = await action(input);
          } catch {
            r = { ok: false, error: NETWORK_ERROR };
          }
          setResult(r);
          const opts = optionsRef.current;
          if (r.ok) {
            opts.onSuccess?.(r.data, input);
            if (!opts.silent) eventsRef.current.onSuccess?.();
          } else if (opts.onError) {
            opts.onError(r.error, input);
          } else if (!opts.silent) {
            eventsRef.current.onError?.(r.error);
          }
          resolve(r);
        });
      }),
    [action],
  );

  const reset = useCallback(() => setResult(null), []);

  return {
    execute,
    isPending,
    result,
    data: result?.ok ? result.data : undefined,
    error: result && !result.ok ? result.error : undefined,
    fieldErrors: result && !result.ok ? result.error.fieldErrors : undefined,
    reset,
  };
}
