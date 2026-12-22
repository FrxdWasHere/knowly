/**
 * Dark mode is back. These are static guards so a future edit that
 * re-removes it fails here:
 *
 * - styles.css must contain a `.dark` token block with a dark
 *   color-scheme (the `dark:` Tailwind variant stays declared).
 * - theme-dom.ts must toggle the dark class from the resolved mode, and
 *   must consult the system preference for "system" — but shared views
 *   resolve from the recipient's explicit toggle, never the OS.
 * - error-page.ts (the standalone error page) stays always-light by
 *   design: it renders when theming itself may be broken.
 * - The theme setting UI exists: a theme picker in Settings and
 *   onboarding, and a theme toggle in the command palette.
 * - Sonner toasts follow the resolved theme (no forced theme="light").
 * - The Settings type carries a real theme field, the default is light,
 *   and normalizeState preserves a valid saved theme.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
}

describe("dark mode present: the stylesheet carries a .dark token block", () => {
  it("styles.css has a .dark block with a dark color-scheme", () => {
    const css = read("../styles.css");
    const block = css.match(/^\.dark\s*\{[^}]*\}/m);
    expect(block).not.toBeNull();
    expect(block![0]).toContain("color-scheme: dark");
    expect(css).toContain("color-scheme: dark");
  });

  it("the dark Tailwind variant stays declared so dark: utilities compile", () => {
    const css = read("../styles.css");
    expect(css).toContain("@custom-variant dark (&:is(.dark *));");
  });

  it("the .dark block overrides the load-bearing tokens", () => {
    const css = read("../styles.css");
    const block = css.match(/^\.dark\s*\{[^}]*\}/m)![0];
    for (const token of [
      "--background",
      "--foreground",
      "--surface",
      "--card",
      "--popover",
      "--primary",
      "--accent",
      "--destructive",
      "--success",
      "--warning",
      "--border",
      "--input",
      "--ring",
      "--sidebar",
      "--shadow-ink",
    ]) {
      expect(block).toContain(token);
    }
  });
});

describe("dark mode present: the theme plumbing can apply dark", () => {
  it("theme-dom.ts toggles the dark class from the resolved mode", () => {
    const source = read("./theme-dom.ts");
    expect(source).toContain('classList.toggle("dark", mode === "dark")');
    expect(source).toContain('classList.toggle("light", mode === "light")');
  });

  it("theme-dom.ts consults the system preference for system mode", () => {
    const source = read("./theme-dom.ts");
    expect(source).toContain("prefers-color-scheme");
    expect(source).toContain("matchMedia");
    expect(source).toContain("resolveTheme");
  });

  it("the bootstrap script resolves a cached system theme via matchMedia", () => {
    const source = read("./theme-dom.ts");
    const script = source.slice(source.indexOf("THEME_BOOTSTRAP_SCRIPT"));
    expect(script).toContain("prefers-color-scheme");
    expect(script).toContain("matchMedia");
  });

  it("shared views resolve from the recipient toggle, never the OS", () => {
    const source = read("./theme-dom.ts");
    expect(source).toContain("knowly.share-theme.v1");
    expect(source).toContain("isSharedPath");
    expect(source).toContain("resolveSharedTheme");
    const script = source.slice(source.indexOf("THEME_BOOTSTRAP_SCRIPT"));
    // The script interpolates SHARED_THEME_CACHE_KEY ("knowly.share-theme.v1");
    // the runtime value is covered by theme-dom.test.ts bootstrap tests.
    expect(script).toContain("SHARED_THEME_CACHE_KEY");
  });

  it("resolveTheme reads the settings theme and falls back on garbage", () => {
    const source = read("./theme-dom.ts");
    expect(source).toMatch(/settings\.theme/);
    expect(source).toContain("isThemeMode");
  });
});

describe("dark mode present: the standalone error page stays light-only", () => {
  it("error-page.ts has no dark variant and reads no cached theme", () => {
    const source = read("./error-page.ts");
    expect(source).not.toContain(":root.dark");
    expect(source).not.toContain("color-scheme: dark");
    expect(source).not.toContain("knowly.theme");
  });
});

describe("dark mode present: the setting UI exists", () => {
  it("Settings and onboarding import the theme picker", () => {
    expect(read("../routes/_authenticated/settings.tsx")).toContain("components/theme-picker");
    expect(read("../routes/_authenticated/onboarding.tsx")).toContain("components/theme-picker");
  });

  it("the command palette has a theme toggle", () => {
    const source = read("../components/command-palette.tsx");
    expect(source).toContain("switch theme");
    expect(source).toContain("nextThemeMode");
  });

  it("the Settings type carries a real theme field with a light default", () => {
    expect(read("./types.ts")).toMatch(/theme:\s*ThemeMode/);
    expect(read("./defaults.ts")).toContain('theme: "light"');
    expect(read("../store/knowly.tsx")).toContain("settings.theme");
    expect(read("../store/knowly.tsx")).toContain("isThemeMode");
  });
});

describe("dark mode present: third-party toasts follow the theme", () => {
  it("the Sonner wrapper does not force theme=light", () => {
    const source = read("../components/ui/sonner.tsx");
    expect(source).not.toContain('theme="light"');
  });
});

describe("dark mode present: system follows the OS live", () => {
  it("the store re-applies when the OS preference flips under 'system'", () => {
    const store = read("../store/knowly.tsx");
    // Effective theme (device choice, else account): an imported light
    // account theme must not unsubscribe a device "system" choice.
    expect(store).toContain('effectiveThemeMode(state.settings) !== "system"');
    expect(store).toContain('window.matchMedia("(prefers-color-scheme: dark)")');
    expect(store).toContain('query.addEventListener("change", onChange)');
    expect(store).toContain("applyThemeToRoot(state.settings)");
  });
});

describe("dark mode present: Potato Mode stays theme-neutral", () => {
  it("potato rules carry no fixed colours and keep the focus halo", () => {
    const css = read("../styles.css");
    const start = css.indexOf(".potato-mode *,");
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf("::selection", start));
    // No colour literals at all: separation comes from the theme's
    // borders, rings and heatmap fills, not from potato's own palette.
    expect(block).not.toContain("oklch(");
    expect(block).not.toContain("#");
    expect(block).not.toContain("rgb(");
    // The focus halo is a box-shadow and must survive the flattening.
    expect(block).toContain(".potato-mode *:not(:focus-visible)");
    expect(block).toContain("box-shadow: none !important;");
  });
});

describe("dark mode present: reading pages remap app text tokens to document vars", () => {
  it("styles.css remaps muted/foreground text inside .document-reading", () => {
    // App tokens are unreadable inside a document article whenever the
    // app theme and the document theme disagree (measured: light-app
    // muted on terminal paper 2.40:1, dark-app muted on classic paper
    // 2.31:1, full-strength app foreground ~1:1 either way). The remap
    // mirrors the print-side rule for .print-page.
    const css = read("../styles.css");
    expect(css).toContain(".document-reading .text-muted-foreground");
    expect(css).toContain("color: var(--document-muted) !important;");
    expect(css).toContain('.document-reading [class*="text-foreground"]');
    expect(css).toContain("color: var(--document-ink) !important;");
    expect(css).toContain('.document-reading [class*="text-foreground/80"]');
    expect(css).toContain('.document-reading [class*="text-foreground/70"]');
  });
});

describe("Chromium 109: scoped ring colours cannot poison box-shadow (CodeRabbit, PR #78)", () => {
  it("every scoped --tw-ring-color color-mix sits inside @supports, solid outside", () => {
    const css = read("../styles.css");
    // A custom property does not drop an unsupported color-mix on
    // Chromium 109 — it wins the cascade and box-shadow computes to
    // none. So no bare `--tw-ring-color: color-mix(...)` may appear
    // outside an @supports block, and each ring utility keeps its
    // solid fallback rule.
    const supportsBlocks =
      css.match(/@supports \(color: color-mix\(in srgb, red, blue\)\) \{[\s\S]*?\n\}/g) ?? [];
    const insideSupports = supportsBlocks.join("\n");
    const ringMixes = css.match(/--tw-ring-color: color-mix\([^)]*\)/g) ?? [];
    expect(ringMixes.length).toBeGreaterThan(0);
    for (const mix of ringMixes) {
      expect(insideSupports).toContain(mix);
    }
    for (const utility of [
      "ring-primary\\/30",
      "ring-primary\\/20",
      "ring-accent\\/40",
      "hover\\:ring-primary\\/60:hover",
    ]) {
      expect(css).toContain(`.paper-skin .${utility}`);
    }
    expect(css).toContain("--tw-ring-color: var(--primary);");
    expect(css).toContain("--tw-ring-color: var(--accent);");
  });

  it("paper-skin token mixes are @supports-gated with solid fallbacks", () => {
    const css = read("../styles.css");
    const paperBlock = css.match(/^\.paper-skin \{[^}]*\}/m)![0];
    // Same custom-property trap for the pinned tokens themselves.
    expect(paperBlock).not.toContain("color-mix(");
    expect(paperBlock).toContain("--secondary: #eef1f5;");
    expect(paperBlock).toContain("--accent: #e2e8f0;");
    expect(css).toContain("--secondary: color-mix(in srgb, var(--exam-accent) 7%, #ffffff);");
    expect(css).toContain("--accent: color-mix(in srgb, var(--exam-accent) 11%, #ffffff);");
  });
});

describe("device wipe clears the theme it promises to delete (CodeRabbit, PR #78)", () => {
  it("resetAll clears the device override and does not preserve the account theme", () => {
    const source = read("../store/knowly.tsx");
    const resetAll = source.slice(source.indexOf("const resetAll = useCallback"));
    const body = resetAll.slice(0, resetAll.indexOf("const exportState"));
    expect(body).toContain("clearDeviceThemeMode();");
    expect(body).toContain("markDeviceThemeMigrated();");
    expect(body).not.toContain("theme: s.settings.theme");
  });
});
