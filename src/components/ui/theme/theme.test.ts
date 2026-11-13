import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND_PRESETS, BRAND_PRESET_TOKENS } from "./brand-presets";
import { brandCss } from "./brand-style";
import { contrast, deriveAccent, parseHex } from "./color";
import { themeScript } from "./theme-script";

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

function block(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, `missing ${selector} in globals.css`).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf("}", start));
}

describe("brand presets", () => {
  it("globals.css matches brand-presets.ts for every preset (light and dark)", () => {
    for (const brand of BRAND_PRESETS) {
      const tokens = BRAND_PRESET_TOKENS[brand];
      const light = brand === "teal" ? block(":root,\n[data-theme=\"light\"]") : block(`[data-brand="${brand}"]`);
      expect(light).toContain(`--accent: ${tokens.light.accent};`);
      expect(light).toContain(`--accent-soft: ${tokens.light.accentSoft};`);
      expect(light).toContain(`--accent-ink: ${tokens.light.accentInk};`);
      expect(light).toContain(`--accent-contrast: ${tokens.light.accentContrast};`);
      const dark =
        brand === "teal"
          ? block('[data-theme="dark"]')
          : block(`[data-brand="${brand}"][data-theme="dark"],\n[data-theme="dark"] [data-brand="${brand}"]`);
      expect(dark).toContain(`--accent: ${tokens.dark.accent};`);
      expect(dark).toContain(`--accent-soft: ${tokens.dark.accentSoft};`);
      expect(dark).toContain(`--accent-contrast: ${tokens.dark.accentContrast};`);
    }
  });

  it("every preset has readable text on the accent and accent-ink on soft", () => {
    for (const brand of BRAND_PRESETS) {
      for (const theme of ["light", "dark"] as const) {
        const t = BRAND_PRESET_TOKENS[brand][theme];
        const accent = parseHex(t.accent);
        const on = parseHex(t.accentContrast);
        const ink = parseHex(t.accentInk);
        const soft = parseHex(t.accentSoft);
        if (!accent || !on || !ink || !soft) throw new Error("bad hex");
        expect(contrast(accent, on), `${brand}/${theme} accent-contrast`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(ink, soft), `${brand}/${theme} accent-ink on soft`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("deriveAccent", () => {
  const surfaces = { light: parseHex("#ffffff"), dark: parseHex("#141c1b") };

  it.each(["#ffcc00", "#00ff00", "#0d7a68", "#111111", "#f0f0f0", "#e11d48", "#abc"])("is contrast-safe for %s", (hex) => {
    for (const theme of ["light", "dark"] as const) {
      const t = deriveAccent(hex, theme);
      if (!t) throw new Error("expected tokens");
      const accent = parseHex(t.accent);
      const surface = surfaces[theme];
      const on = parseHex(t.accentContrast);
      const ink = parseHex(t.accentInk);
      const soft = parseHex(t.accentSoft);
      if (!accent || !surface || !on || !ink || !soft) throw new Error("bad hex");
      expect(contrast(accent, surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(accent, on)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(ink, soft)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("rejects invalid colours", () => {
    expect(deriveAccent("red", "light")).toBeNull();
    expect(deriveAccent("#12345", "dark")).toBeNull();
  });
});

describe("brandCss", () => {
  it("returns null for invalid input", () => {
    expect(brandCss({ color: "url(javascript:alert(1))" })).toBeNull();
    expect(brandCss({})).toBeNull();
    expect(brandCss({ color: "#123456", scope: "</style><script>" })).toBeNull();
  });

  it("emits light, dark and system rules", () => {
    const out = brandCss({ color: "#7c3aed" });
    expect(out).toContain(":root:root:root{--accent:");
    expect(out).toContain('[data-theme="dark"]');
    expect(out).toContain("prefers-color-scheme: dark");
    expect(out).not.toContain("<");
  });

  it("supports presets, including pinning the default teal", () => {
    expect(brandCss({ brand: "rose" })).toContain(BRAND_PRESET_TOKENS.rose.light.accent);
    expect(brandCss({ brand: "teal" })).toContain(BRAND_PRESET_TOKENS.teal.dark.accent);
  });
});

describe("themeScript", () => {
  it("applies the stored theme and brand", () => {
    document.cookie = "debrief-theme=dark; path=/";
    document.cookie = "debrief-brand=indigo; path=/";
    new Function(themeScript)();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(document.documentElement.getAttribute("data-brand")).toBe("indigo");
  });

  it("ignores unknown brands and resolves system", () => {
    document.documentElement.removeAttribute("data-brand");
    document.cookie = "debrief-theme=system; path=/";
    document.cookie = "debrief-brand=evil; path=/";
    new Function(themeScript)();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(document.documentElement.hasAttribute("data-brand")).toBe(false);
  });
});
