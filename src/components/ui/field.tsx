"use client";

import { createContext, useContext, useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "./cn";
import { InfoTip } from "./info-tip";

export interface FieldContextValue {
  /** id of the control (label htmlFor points here). */
  id: string;
  labelId: string;
  hintId: string;
  errorId: string;
  /** Space-separated ids for aria-describedby (hint and error when present). */
  describedBy: string | undefined;
  invalid: boolean;
  required: boolean;
  disabled: boolean;
}

const FieldContext = createContext<FieldContextValue | null>(null);

/** Field wiring for controls. Returns null outside a Field. */
export function useField(): FieldContextValue | null {
  return useContext(FieldContext);
}

/** Merge a control's own aria props with the surrounding Field. */
export function useFieldControlProps(props: {
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "true" | "false" | "grammar" | "spelling";
  required?: boolean;
  disabled?: boolean;
}) {
  const field = useField();
  const describedBy = [field?.describedBy, props["aria-describedby"]].filter(Boolean).join(" ") || undefined;
  const invalid = props["aria-invalid"] ?? (field?.invalid ? true : undefined);
  return {
    id: props.id ?? field?.id,
    "aria-describedby": describedBy,
    "aria-invalid": invalid,
    required: props.required ?? (field?.required || undefined),
    disabled: props.disabled ?? (field?.disabled || undefined),
  };
}

export function FieldLabel({ className, children, required, optional, info, infoLabel, ...props }: ComponentProps<"label"> & {
  required?: boolean;
  optional?: boolean;
  info?: ReactNode;
  infoLabel?: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <label data-slot="field-label" className={cn("text-small font-semibold text-ink-2", className)} {...props}>
        {children}
        {required && (
          <>
            <span aria-hidden className="ml-0.5 text-danger">
              *
            </span>
            <span className="sr-only"> (required)</span>
          </>
        )}
        {optional && <span className="ml-1 font-normal text-ink-3">(optional)</span>}
      </label>
      {info && <InfoTip label={infoLabel ?? `About ${typeof children === "string" ? children : "this field"}`}>{info}</InfoTip>}
    </div>
  );
}

export function FieldHint({ className, ...props }: ComponentProps<"p">) {
  return <p data-slot="field-hint" className={cn("text-caption text-ink-3", className)} {...props} />;
}

export function FieldError({ className, children, ...props }: ComponentProps<"p">) {
  if (!children) return null;
  return (
    <p data-slot="field-error" role="alert" className={cn("flex items-start gap-1 text-caption font-medium text-danger", className)} {...props}>
      {children}
    </p>
  );
}

export interface FieldProps extends Omit<ComponentProps<"div">, "children"> {
  label?: ReactNode;
  /** Short help shown under the control. */
  hint?: ReactNode;
  /** Explanation in an (i) InfoTip next to the label. */
  info?: ReactNode;
  infoLabel?: string;
  /** Error message; marks the control invalid. */
  error?: ReactNode;
  required?: boolean;
  /** Shows "(optional)" next to the label. */
  optional?: boolean;
  disabled?: boolean;
  /** Visually hide the label (still announced). */
  hideLabel?: boolean;
  /** Control id; generated when omitted. */
  id?: string;
  children: ReactNode;
}

/** Label + control + hint + error, with ids wired for assistive tech. */
export function Field({
  label,
  hint,
  info,
  infoLabel,
  error,
  required = false,
  optional = false,
  disabled = false,
  hideLabel = false,
  id,
  className,
  children,
  ...props
}: FieldProps) {
  const auto = useId();
  const controlId = id ?? `field-${auto}`;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const invalid = Boolean(error);
  const describedBy = [hint ? hintId : null, invalid ? errorId : null].filter(Boolean).join(" ") || undefined;
  const value: FieldContextValue = {
    id: controlId,
    labelId: `${controlId}-label`,
    hintId,
    errorId,
    describedBy,
    invalid,
    required,
    disabled,
  };
  return (
    <FieldContext.Provider value={value}>
      <div data-slot="field" data-invalid={invalid || undefined} className={cn("grid min-w-0 content-start gap-1.5", className)} {...props}>
        {label && (
          <FieldLabel
            id={value.labelId}
            htmlFor={controlId}
            required={required}
            optional={optional}
            info={info}
            infoLabel={infoLabel}
            className={hideLabel ? "sr-only" : undefined}
          >
            {label}
          </FieldLabel>
        )}
        {children}
        {hint && <FieldHint id={hintId}>{hint}</FieldHint>}
        <FieldError id={errorId}>{error}</FieldError>
      </div>
    </FieldContext.Provider>
  );
}

export interface FieldsetProps extends ComponentProps<"fieldset"> {
  legend: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  hideLegend?: boolean;
}

/** Groups related controls (radio groups, checkbox lists) under a legend. */
export function Fieldset({ legend, hint, error, hideLegend, className, children, ...props }: FieldsetProps) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  return (
    <fieldset
      data-slot="fieldset"
      aria-describedby={describedBy}
      aria-invalid={error ? true : undefined}
      className={cn("m-0 grid min-w-0 gap-2 border-0 p-0", className)}
      {...props}
    >
      <legend className={cn("mb-1 p-0 text-small font-semibold text-ink-2", hideLegend && "sr-only")}>{legend}</legend>
      {hint && <FieldHint id={`${id}-hint`}>{hint}</FieldHint>}
      {children}
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </fieldset>
  );
}
