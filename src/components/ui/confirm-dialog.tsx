"use client";

import { createContext, useCallback, useContext, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { AlertDialog } from "radix-ui";
import { CircleAlert } from "lucide-react";
import { cn } from "./cn";
import { Button } from "./button";

export interface ConfirmOptions {
  title: ReactNode;
  description?: ReactNode;
  /** Say exactly what happens: "Delete quiz", "Remove from DSA Batch 7". */
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
}

export interface ConfirmDialogProps extends ConfirmOptions {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Element that opens the dialog (rendered with asChild). */
  trigger?: ReactNode;
  /**
   * Runs on confirm. If it returns a promise the dialog stays open with a loading button until it settles:
   * resolve closes the dialog, reject shows the error message inline and keeps it open.
   */
  onConfirm: () => void | Promise<unknown>;
  /** Shown when the rejection has no message. */
  errorFallback?: string;
}

function messageOf(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return fallback;
}

/** Asks before a destructive or important action. Never use window.confirm. */
export function ConfirmDialog({
  open: openProp,
  onOpenChange,
  trigger,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  tone = "default",
  onConfirm,
  errorFallback = "Something went wrong. Please try again.",
}: ConfirmDialogProps) {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setOpen = (next: boolean) => {
    if (pending && !next) return; // don't close while working
    if (!next) setError(null);
    if (openProp === undefined) setOpenState(next);
    onOpenChange?.(next);
  };

  const handleConfirm = async (event: MouseEvent) => {
    event.preventDefault(); // we close ourselves
    setError(null);
    let result: void | Promise<unknown>;
    try {
      result = onConfirm();
    } catch (err) {
      setError(messageOf(err, errorFallback));
      return;
    }
    if (result instanceof Promise) {
      setPending(true);
      try {
        await result;
        setPending(false);
        if (openProp === undefined) setOpenState(false);
        onOpenChange?.(false);
      } catch (err) {
        setPending(false);
        setError(messageOf(err, errorFallback));
      }
      return;
    }
    if (openProp === undefined) setOpenState(false);
    onOpenChange?.(false);
  };

  return (
    <AlertDialog.Root open={open} onOpenChange={setOpen}>
      {trigger && <AlertDialog.Trigger asChild>{trigger}</AlertDialog.Trigger>}
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-(--z-modal) bg-scrim data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out" />
        <AlertDialog.Content
          data-slot="confirm-dialog"
          data-tone={tone}
          aria-busy={pending || undefined}
          className={cn(
            "fixed left-1/2 top-1/2 z-(--z-modal) grid w-[calc(100vw-32px)] max-w-[440px] -translate-x-1/2 -translate-y-1/2 gap-4",
            "rounded-lg border border-line bg-overlay p-5 text-ink shadow-lg outline-none",
            "data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out",
            "max-sm:bottom-[env(safe-area-inset-bottom,0px)] max-sm:top-auto max-sm:w-full max-sm:max-w-none max-sm:translate-y-0 max-sm:rounded-b-none max-sm:p-4 max-sm:pb-[calc(16px+env(safe-area-inset-bottom,0px))]",
          )}
          onEscapeKeyDown={(e) => {
            if (pending) e.preventDefault();
          }}
        >
          <div className="flex gap-3">
            {tone === "danger" && (
              <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-danger-soft text-danger">
                <CircleAlert className="size-5" />
              </span>
            )}
            <div className="grid min-w-0 gap-1.5">
              <AlertDialog.Title className="font-display text-h3">{title}</AlertDialog.Title>
              {description ? (
                <AlertDialog.Description className="text-small text-ink-2">{description}</AlertDialog.Description>
              ) : (
                <AlertDialog.Description className="sr-only">Confirm to continue.</AlertDialog.Description>
              )}
            </div>
          </div>
          {error && (
            <p role="alert" className="rounded-sm bg-danger-soft px-3 py-2 text-small text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 max-sm:flex-col-reverse max-sm:[&>*]:w-full">
            <AlertDialog.Cancel asChild>
              <Button variant="secondary" disabled={pending}>
                {cancelLabel}
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button variant={tone === "danger" ? "danger" : "primary"} loading={pending} onClick={handleConfirm}>
                {confirmLabel}
              </Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;
const ConfirmContext = createContext<ConfirmFn | null>(null);

/** Enables `useConfirm()` below it. Mount once (the app shells do). */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [open, setOpen] = useState(false);
  const resolver = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>((opts) => {
    resolver.current?.(false);
    setOptions(opts);
    setOpen(true);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const settle = (value: boolean) => {
    resolver.current?.(value);
    resolver.current = null;
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {options && (
        <ConfirmDialog
          {...options}
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) settle(false);
          }}
          onConfirm={() => settle(true)}
        />
      )}
    </ConfirmContext.Provider>
  );
}

/** `const confirm = useConfirm(); if (await confirm({ title, confirmLabel })) …` Requires ConfirmProvider. */
export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm must be used inside <ConfirmProvider>");
  return ctx;
}
