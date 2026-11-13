"use client";

import { useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ToggleGroup } from "radix-ui";
import { Smartphone, X } from "lucide-react";
import { BrandLogo } from "@/components/shell/brand-logo";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { BRAND_LABELS, BRAND_PRESETS, BRAND_PRESET_TOKENS, isBrandPreset } from "@/components/ui/theme/brand-presets";
import { BrandStyle } from "@/components/ui/theme/brand-style";
import { isHexColor } from "@/components/ui/theme/color";
import { useTheme } from "@/components/ui/theme/theme-provider";
import { ThemeSwitch } from "@/components/ui/theme/theme-switch";

const SECTIONS = [
  { id: "tokens", label: "Tokens" },
  { id: "forms", label: "Actions & forms" },
  { id: "display", label: "Display" },
  { id: "layout", label: "Layout" },
  { id: "overlays", label: "Overlays" },
  { id: "navigation", label: "Navigation" },
  { id: "data", label: "Data" },
  { id: "shells", label: "App shells" },
];

export function Gallery({ children }: { children: ReactNode }) {
  const params = useSearchParams();
  const inFrame = params.get("frame") === "1";
  const accentParam = params.get("accent");
  const { theme, resolvedTheme, brand, setBrand } = useTheme();
  const [accent, setAccent] = useState<string>(accentParam && isHexColor(accentParam) ? accentParam : "");
  const [phone, setPhone] = useState(false);

  const frameSrc = `/dev/ui?frame=1${accent ? `&accent=${encodeURIComponent(accent)}` : ""}`;

  return (
    <div className="min-h-dvh bg-bg">
      <BrandStyle color={accent || null} />
      {!inFrame && (
        <header className="sticky top-0 z-(--z-sticky) border-b border-line bg-surface">
          <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-4 gap-y-2 px-(--gutter) py-2.5">
            <div className="flex items-center gap-2">
              <BrandLogo />
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[0.72rem] font-semibold text-ink-2">Design system</span>
            </div>
            <div className="ms-auto flex flex-wrap items-center gap-3">
              <ThemeSwitch />
              <ToggleGroup.Root
                type="single"
                aria-label="Brand preset"
                value={brand}
                onValueChange={(v) => {
                  if (isBrandPreset(v)) {
                    setAccent("");
                    setBrand(v);
                  }
                }}
                className="flex items-center gap-1"
              >
                {BRAND_PRESETS.map((b) => (
                  <ToggleGroup.Item
                    key={b}
                    value={b}
                    aria-label={BRAND_LABELS[b]}
                    title={BRAND_LABELS[b]}
                    className="grid size-8 place-items-center rounded-full border-2 border-transparent focus-visible:focus-ring data-[state=on]:border-ink"
                  >
                    <span className="size-5 rounded-full" style={{ background: BRAND_PRESET_TOKENS[b][resolvedTheme].accent }} />
                  </ToggleGroup.Item>
                ))}
              </ToggleGroup.Root>
              <label className="flex items-center gap-1.5 text-small font-semibold text-ink-2">
                Custom
                <input
                  type="color"
                  value={accent || "#7c3aed"}
                  onChange={(e) => setAccent(e.target.value)}
                  className="h-8 w-10 cursor-pointer rounded-sm border border-line-strong bg-surface p-0.5"
                  aria-label="Custom accent colour"
                />
              </label>
              {accent && (
                <Button size="sm" variant="ghost" iconLeft={<X />} onClick={() => setAccent("")}>
                  Clear {accent}
                </Button>
              )}
              <Button
                size="sm"
                variant={phone ? "primary" : "secondary"}
                iconLeft={<Smartphone />}
                aria-pressed={phone}
                onClick={() => setPhone((p) => !p)}
                className="max-lg:hidden"
              >
                Phone preview
              </Button>
            </div>
          </div>
          <nav aria-label="Gallery sections" className="mx-auto max-w-[1400px] overflow-x-auto px-(--gutter) scrollbar-none">
            <ul className="flex gap-1 pb-2">
              {SECTIONS.map((s) => (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    className="block rounded-full px-3 py-1 text-small font-semibold whitespace-nowrap text-ink-2 hover:bg-surface-2 hover:text-ink focus-visible:focus-ring"
                  >
                    {s.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </header>
      )}

      <div className={cn("mx-auto grid max-w-[1400px] gap-8 px-(--gutter) py-8 max-sm:py-5", phone && !inFrame && "lg:grid-cols-[minmax(0,1fr)_414px]")}>
        <main id="main" className="grid min-w-0 gap-12">
          {children}
        </main>
        {phone && !inFrame && (
          <aside aria-label="Phone preview" className="max-lg:hidden">
            <div className="sticky top-[120px] grid justify-items-center gap-2">
              <div className="overflow-hidden rounded-[36px] border-[10px] border-ink bg-ink shadow-lg">
                <iframe
                  key={`${theme}-${brand}-${accent}`}
                  title="Gallery at 390px"
                  src={frameSrc}
                  className="block h-[720px] w-[390px] rounded-[26px] bg-bg"
                />
              </div>
              <p className="text-caption text-ink-3">390 × 720 · reloads when the theme changes</p>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
