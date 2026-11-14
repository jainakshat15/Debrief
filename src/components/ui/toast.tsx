"use client";

import type { CSSProperties, ReactNode } from "react";
import { Toaster as Sonner, toast as sonnerToast, type ExternalToast } from "sonner";
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react";
import { Spinner } from "./spinner";
import { useTheme } from "./theme";

const toasterStyle = {
  "--normal-bg": "var(--overlay)",
  "--normal-border": "var(--line)",
  "--normal-text": "var(--ink)",
  "--success-bg": "var(--overlay)",
  "--success-border": "var(--line)",
  "--success-text": "var(--ink)",
  "--error-bg": "var(--overlay)",
  "--error-border": "var(--line)",
  "--error-text": "var(--ink)",
  "--info-bg": "var(--overlay)",
  "--info-border": "var(--line)",
  "--info-text": "var(--ink)",
  "--warning-bg": "var(--overlay)",
  "--warning-border": "var(--line)",
  "--warning-text": "var(--ink)",
  "--border-radius": "var(--radius-md)",
  "--z-index": "var(--z-toast)",
  fontFamily: "var(--font-sans)",
} as CSSProperties;

/**
 * Mount once (the root layout does). Bottom-right on desktop; on phones bottom-center, above the tab bar and above
 * any sticky footer action bar (elements with `data-sticky-footer` raise `--toast-bottom`, see globals.css).
 */
export function Toaster() {
  const { resolvedTheme } = useTheme();
  return (
    <Sonner
      theme={resolvedTheme}
      position="bottom-right"
      closeButton
      richColors={false}
      visibleToasts={4}
      style={toasterStyle}
      offset={{ bottom: "calc(16px + var(--mob-bottom) + var(--toast-bottom))", right: "16px" }}
      mobileOffset={{ bottom: "calc(12px + var(--mob-bottom) + var(--toast-bottom))", left: "12px", right: "12px" }}
      containerAriaLabel="Notifications"
      icons={{
        success: <CircleCheck className="size-[18px] text-success" aria-hidden />,
        error: <CircleAlert className="size-[18px] text-danger" aria-hidden />,
        info: <Info className="size-[18px] text-info" aria-hidden />,
        warning: <TriangleAlert className="size-[18px] text-warning" aria-hidden />,
        loading: <Spinner size="sm" label={null} className="text-accent-ink" />,
        close: <X className="size-3" aria-hidden />,
      }}
      toastOptions={{
        closeButtonAriaLabel: "Dismiss",
        classNames: {
          toast: "!shadow-md !gap-2.5 !text-[0.875rem] !border-line",
          title: "!font-semibold !text-ink",
          description: "!text-ink-2 !text-small",
          actionButton: "!bg-accent !text-accent-contrast !font-semibold !rounded-xs",
          cancelButton: "!bg-surface-2 !text-ink !rounded-xs",
          closeButton: "!bg-overlay !border-line !text-ink-2 hover:!bg-surface-2",
          error: "!border-l-4 !border-l-danger",
          success: "!border-l-4 !border-l-success",
          warning: "!border-l-4 !border-l-warning",
          info: "!border-l-4 !border-l-info",
        },
      }}
    />
  );
}

export type ToastOptions = ExternalToast;
type Message = ReactNode;

function base(message: Message, options?: ToastOptions) {
  return sonnerToast(message, options);
}

/**
 * Toasts confirm what happened ("Quiz saved") or say what failed and what to do. Import from here,
 * never from sonner directly.
 */
export const toast = Object.assign(base, {
  success: (message: Message, options?: ToastOptions) => sonnerToast.success(message, options),
  error: (message: Message, options?: ToastOptions) => sonnerToast.error(message, { duration: 8000, ...options }),
  info: (message: Message, options?: ToastOptions) => sonnerToast.info(message, options),
  warning: (message: Message, options?: ToastOptions) => sonnerToast.warning(message, options),
  loading: (message: Message, options?: ToastOptions) => sonnerToast.loading(message, options),
  /** Shows loading, then success or error when the promise settles. Returns the original promise. */
  promise: <T,>(
    promise: Promise<T> | (() => Promise<T>),
    messages: { loading: Message; success: Message | ((data: T) => Message); error: Message | ((error: unknown) => Message) },
  ): Promise<T> => {
    const result = sonnerToast.promise(promise, messages);
    return (result as { unwrap: () => Promise<T> }).unwrap();
  },
  dismiss: (id?: string | number) => sonnerToast.dismiss(id),
});
