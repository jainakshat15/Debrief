"use client";

import type { ComponentProps, ReactNode } from "react";
import {
  Controller,
  FormProvider,
  useForm,
  useFormContext,
  useFormState,
  type Control,
  type ControllerFieldState,
  type ControllerRenderProps,
  type FieldPath,
  type FieldValues,
  type Path,
  type Resolver,
  type SubmitErrorHandler,
  type SubmitHandler,
  type UseFormProps,
  type UseFormReturn,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { CircleAlert } from "lucide-react";
import { Button, type ButtonProps } from "./button";
import { cn } from "./cn";
import { Field, type FieldProps } from "./field";

/* ---------- useZodForm ---------- */

type ZodObjectLike = z.ZodType<FieldValues, FieldValues>;

/**
 * react-hook-form wired to a zod schema (the same schema the server action validates with).
 * Validates on blur first, then on change once a field was touched.
 */
export function useZodForm<S extends ZodObjectLike>(
  schema: S,
  options?: Omit<UseFormProps<z.input<S>, unknown, z.output<S>>, "resolver">,
): UseFormReturn<z.input<S>, unknown, z.output<S>> {
  return useForm<z.input<S>, unknown, z.output<S>>({
    mode: "onTouched",
    ...options,
    // zodResolver infers loosely for generic schemas; the schema type guarantees these input/output types.
    resolver: zodResolver(schema) as unknown as Resolver<z.input<S>, unknown, z.output<S>>,
  });
}

/* ---------- Form ---------- */

export interface FormProps<TInput extends FieldValues, TOutput>
  extends Omit<ComponentProps<"form">, "onSubmit" | "onInvalid"> {
  form: UseFormReturn<TInput, unknown, TOutput>;
  onSubmit: SubmitHandler<TOutput>;
  onInvalid?: SubmitErrorHandler<TInput>;
}

/** A <form> bound to react-hook-form. Browser validation is off; zod messages show inline. */
export function Form<TInput extends FieldValues, TOutput>({ form, onSubmit, onInvalid, className, children, ...props }: FormProps<TInput, TOutput>) {
  return (
    <FormProvider {...form}>
      <form data-slot="form" noValidate onSubmit={form.handleSubmit(onSubmit, onInvalid)} className={cn("grid gap-5", className)} {...props}>
        {children}
      </form>
    </FormProvider>
  );
}

/* ---------- FormField ---------- */

export interface FormFieldProps<TValues extends FieldValues, TName extends FieldPath<TValues>>
  extends Omit<FieldProps, "children" | "error" | "id"> {
  name: TName;
  /** Pass `form.control` for type inference; defaults to the surrounding Form. */
  control?: Control<TValues, unknown, FieldValues>;
  /** Render the control. Spread `field` onto inputs; map value/onChange for custom controls. */
  children: (field: ControllerRenderProps<TValues, TName>, state: ControllerFieldState) => ReactNode;
  id?: string;
}

/** A Field connected to the form: shows the field's zod or server error inline and wires aria. */
export function FormField<TValues extends FieldValues, TName extends FieldPath<TValues>>({
  name,
  control,
  children,
  id,
  ...fieldProps
}: FormFieldProps<TValues, TName>) {
  const ctx = useFormContext<TValues>();
  return (
    <Controller<TValues, TName>
      name={name}
      control={(control ?? ctx.control) as Control<TValues>}
      render={({ field, fieldState }) => (
        <Field id={id ?? `ff-${String(name).replace(/[^\w-]/g, "-")}`} error={fieldState.error?.message} {...fieldProps}>
          {children(field, fieldState)}
        </Field>
      )}
    />
  );
}

/* ---------- server errors ---------- */

export type ServerFieldErrors = Record<string, string[] | string | undefined>;

/**
 * Show errors returned by a server action (`fieldErrors`) on the matching fields and focus the first.
 * A form-level message (or errors for unknown fields) goes to `root.server` — render it with <FormError />.
 */
export function applyServerErrors<TInput extends FieldValues, TOutput>(
  form: UseFormReturn<TInput, unknown, TOutput>,
  fieldErrors: ServerFieldErrors | undefined,
  formError?: string,
): void {
  const known = new Set(Object.keys(form.getValues() ?? {}));
  const unknownMessages: string[] = [];
  let focused = false;
  for (const [key, raw] of Object.entries(fieldErrors ?? {})) {
    const message = Array.isArray(raw) ? raw[0] : raw;
    if (!message) continue;
    const root = key.split(".")[0] ?? key;
    if (!known.has(root)) {
      unknownMessages.push(message);
      continue;
    }
    form.setError(key as Path<TInput>, { type: "server", message }, { shouldFocus: !focused });
    focused = true;
  }
  const rootMessage = formError ?? (unknownMessages.length ? unknownMessages.join(" ") : undefined);
  if (rootMessage) form.setError("root.server", { type: "server", message: rootMessage });
}

/* ---------- FormError / FormActions / FormSubmit ---------- */

export interface FormErrorProps extends Omit<ComponentProps<"div">, "children" | "title"> {
  /** Override the message (default: the form's `root.server` / `root` error). */
  message?: ReactNode;
  title?: ReactNode;
}

/** Form-level error (e.g. "Couldn't save. Check your connection and try again."). Renders nothing when there is none. */
export function FormError({ message, title, className, ...props }: FormErrorProps) {
  const ctx = useFormContext();
  const { errors } = useFormState({ control: ctx.control });
  const text = message ?? errors.root?.server?.message ?? errors.root?.message;
  if (!text) return null;
  return (
    <div
      data-slot="form-error"
      role="alert"
      className={cn("flex items-start gap-2.5 rounded-sm border border-danger/40 bg-danger-soft px-3 py-2.5 text-small text-ink", className)}
      {...props}
    >
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
      <div className="grid gap-0.5">
        {title && <p className="font-semibold">{title}</p>}
        <p>{text}</p>
      </div>
    </div>
  );
}

export interface FormActionsProps extends ComponentProps<"div"> {
  /** Stick to the bottom of the viewport on phones (long forms), above the tab bar. */
  sticky?: boolean;
  align?: "start" | "end" | "between";
}

/** The button row at the end of a form. Primary action last (rightmost). */
export function FormActions({ sticky = false, align = "end", className, ...props }: FormActionsProps) {
  return (
    <div
      data-slot="form-actions"
      data-sticky-footer={sticky ? "" : undefined}
      className={cn(
        "flex flex-wrap items-center gap-2 max-sm:[&>*]:flex-1",
        align === "end" && "justify-end",
        align === "between" && "justify-between",
        sticky &&
          "max-sm:sticky max-sm:bottom-(--mob-bottom) max-sm:z-(--z-sticky) max-sm:-mx-4 max-sm:border-t max-sm:border-line max-sm:bg-surface max-sm:px-4 max-sm:py-3",
        className,
      )}
      {...props}
    />
  );
}

/** Submit button that shows a spinner while the form is submitting. */
export function FormSubmit({ children, variant = "primary", ...props }: Omit<ButtonProps, "type" | "loading">) {
  const ctx = useFormContext();
  const { isSubmitting } = useFormState({ control: ctx.control });
  return (
    <Button type="submit" variant={variant} loading={isSubmitting} {...props}>
      {children}
    </Button>
  );
}
