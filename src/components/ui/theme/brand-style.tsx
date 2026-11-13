import { BRAND_PRESET_TOKENS, isBrandPreset, type BrandPreset } from "./brand-presets";
import { accentToCss, deriveAccent, isHexColor } from "./color";

export interface BrandStyleProps {
  /** A brand preset. Ignored when a valid `color` is given. */
  brand?: BrandPreset | null;
  /** An institute's brand colour (`#rrggbb` or `#rgb`). Invalid values are ignored. */
  color?: string | null;
  /**
   * CSS selector the accent applies to. Defaults to the whole document (`:root`), which also covers
   * portals (dialogs, menus, toasts). Use a scoped selector only for previews.
   */
  scope?: string;
  nonce?: string;
}

const SAFE_SCOPE = /^[\w\-#.:[\]="' >]+$/;

function rules(scope: string, light: string, dark: string): string {
  if (scope === ":root") {
    // Specificity (0,3,0)/(0,4,0) beats the data-brand presets and the base dark theme.
    const root = ":root:root:root";
    return (
      `${root}{${light}}` +
      `${root}[data-theme="dark"]{${dark}}` +
      `@media (prefers-color-scheme: dark){${root}:not([data-theme="light"]){${dark}}}`
    );
  }
  return (
    `${scope}{${light}}` +
    `[data-theme="dark"] ${scope},${scope}[data-theme="dark"]{${dark}}` +
    `@media (prefers-color-scheme: dark){:root:not([data-theme="light"]) ${scope}{${dark}}}`
  );
}

/** Builds the CSS for a brand override, or null when there is nothing (valid) to apply. */
export function brandCss({ brand, color, scope = ":root" }: Omit<BrandStyleProps, "nonce">): string | null {
  if (!SAFE_SCOPE.test(scope)) return null;
  if (color && isHexColor(color)) {
    const light = deriveAccent(color, "light");
    const dark = deriveAccent(color, "dark");
    if (!light || !dark) return null;
    return rules(scope, accentToCss(light), accentToCss(dark));
  }
  // An explicit preset (teal included) pins the organisation's brand over the user's own preset.
  if (brand && isBrandPreset(brand)) {
    const tokens = BRAND_PRESET_TOKENS[brand];
    return rules(scope, accentToCss(tokens.light), accentToCss(tokens.dark));
  }
  return null;
}

/**
 * Server-safe `<style>` that sets the accent family for an organisation's brand, for light and dark,
 * with contrast-safe text colours. Render it anywhere (layouts, shells); it has no client JS.
 */
export function BrandStyle({ nonce, ...props }: BrandStyleProps) {
  const css = brandCss(props);
  if (!css) return null;
  return <style data-slot="brand-style" nonce={nonce} dangerouslySetInnerHTML={{ __html: css }} />;
}
