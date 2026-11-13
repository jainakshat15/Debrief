"use client";

import { ToggleGroup } from "radix-ui";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "../cn";
import { IconButton } from "../icon-button";
import { isThemePreference, type ThemePreference } from "./brand-presets";
import { useTheme } from "./theme-provider";

const OPTIONS: { value: ThemePreference; label: string; Icon: typeof Sun }[] = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
];

export interface ThemeSwitchProps {
  /**
   * `segmented`: Light / Dark / System radio group (menus, settings).
   * `toggle`: one icon button that flips between light and dark (top bars).
   */
  variant?: "segmented" | "toggle";
  /** Show text labels next to the icons (segmented only). */
  showLabels?: boolean;
  className?: string;
}

export function ThemeSwitch({ variant = "segmented", showLabels = false, className }: ThemeSwitchProps) {
  const { theme, resolvedTheme, setTheme } = useTheme();

  if (variant === "toggle") {
    const next = resolvedTheme === "dark" ? "light" : "dark";
    return (
      <IconButton
        data-slot="theme-switch"
        className={className}
        label={next === "dark" ? "Switch to dark theme" : "Switch to light theme"}
        icon={next === "dark" ? <Moon /> : <Sun />}
        onClick={() => setTheme(next)}
      />
    );
  }

  return (
    <ToggleGroup.Root
      type="single"
      data-slot="theme-switch"
      aria-label="Theme"
      value={theme}
      onValueChange={(value) => {
        if (isThemePreference(value)) setTheme(value);
      }}
      className={cn("inline-flex rounded-full bg-surface-2 p-[3px]", className)}
    >
      {OPTIONS.map(({ value, label, Icon }) => (
        <ToggleGroup.Item
          key={value}
          value={value}
          aria-label={label}
          title={showLabels ? undefined : label}
          className={cn(
            "inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-full px-2 text-small font-semibold text-ink-2 transition-colors",
            "hover:text-ink focus-visible:focus-ring data-[state=on]:bg-surface data-[state=on]:text-ink data-[state=on]:shadow-xs",
            showLabels && "px-3",
          )}
        >
          <Icon aria-hidden className="size-4" />
          {showLabels && <span>{label}</span>}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
