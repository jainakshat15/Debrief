"use client";

import { Children, type ComponentProps, type ReactNode } from "react";
import { Avatar as AvatarPrimitive } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";

export const avatarVariants = cva(
  "relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-bold tracking-[0.02em] select-none",
  {
    variants: {
      size: {
        xs: "size-5 text-[0.55rem]",
        sm: "size-6 text-[0.62rem]",
        md: "size-[30px] text-[0.72rem]",
        lg: "size-[52px] text-base",
        xl: "size-16 text-[1.2rem]",
      },
    },
    defaultVariants: { size: "md" },
  },
);

const TONES = [
  "bg-accent-soft text-accent-ink",
  "bg-info-soft text-info",
  "bg-warning-soft text-warning",
  "bg-danger-soft text-danger",
  "bg-success-soft text-success",
  "bg-surface-2 text-ink-2",
] as const;

/** Stable tone for a name (same person, same colour). */
export function avatarTone(name: string): string {
  let h = 0;
  for (let k = 0; k < name.length; k++) h = (h * 31 + name.charCodeAt(k)) >>> 0;
  return TONES[h % TONES.length] ?? TONES[0];
}

/** "Priya Sharma" → "PS", "aarav" → "A". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "?";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

export type AvatarSize = NonNullable<VariantProps<typeof avatarVariants>["size"]>;

export interface AvatarProps extends Omit<ComponentProps<typeof AvatarPrimitive.Root>, "children">, VariantProps<typeof avatarVariants> {
  name: string;
  src?: string | null;
  /** Hide from assistive tech when the name is already shown next to it. */
  decorative?: boolean;
}

/** A person's photo, falling back to coloured initials. */
export function Avatar({ name, src, size, decorative = false, className, ...props }: AvatarProps) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : name}
      aria-hidden={decorative || undefined}
      className={cn(avatarVariants({ size }), avatarTone(name), className)}
      {...props}
    >
      {src && <AvatarPrimitive.Image src={src} alt="" className="size-full object-cover" />}
      <AvatarPrimitive.Fallback delayMs={src ? 400 : 0} aria-hidden>
        {initials(name)}
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}

export interface AvatarGroupProps extends ComponentProps<"div"> {
  people?: { name: string; src?: string | null }[];
  /** Show at most this many; the rest become "+N". */
  max?: number;
  size?: AvatarSize;
  children?: ReactNode;
}

/** Overlapping avatars with a "+N" overflow. */
export function AvatarGroup({ people, max = 4, size = "sm", children, className, ...props }: AvatarGroupProps) {
  const items: ReactNode[] = people
    ? people.map((p, idx) => <Avatar key={`${p.name}-${idx}`} name={p.name} src={p.src} size={size} />)
    : Children.toArray(children);
  const shown = items.slice(0, max);
  const rest = items.length - shown.length;
  const names = people?.map((p) => p.name);
  return (
    <div
      data-slot="avatar-group"
      role="group"
      aria-label={names ? `${names.slice(0, max).join(", ")}${rest > 0 ? ` and ${rest} more` : ""}` : undefined}
      className={cn("inline-flex items-center", className)}
      {...props}
    >
      {shown.map((node, idx) => (
        <span key={idx} className={cn("rounded-full ring-2 ring-surface", idx > 0 && "-ml-1.5")}>
          {node}
        </span>
      ))}
      {rest > 0 && (
        <span
          aria-hidden={names ? true : undefined}
          className={cn(avatarVariants({ size }), "-ml-1.5 bg-surface-2 text-ink-2 ring-2 ring-surface")}
        >
          +{rest}
        </span>
      )}
    </div>
  );
}
