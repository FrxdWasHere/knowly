/**
 * Dark mode was removed: Knowly is light-only. These are static guards so
 * a future edit that reintroduces a way to turn dark on fails here:
 *
 * - styles.css must not contain a `.dark` token block or a dark
 *   color-scheme (the `dark:` Tailwind variant stays declared because
 *   `dark:` utilities still appear in the codebase — removing it would
 *   fail the build — but the utilities can never trigger: the `.dark`
 *   class is never applied, and the tokens they would read are gone).
 * - theme-dom.ts must never toggle the dark class on, and must never
 *   consult the system preference.
 * - error-page.ts (the standalone error page) must not contain a dark
 *   variant or read a cached theme mode.
 * - The theme setting UI is gone: no ThemePicker import in Settings or
 *   onboarding, no theme toggle in the command palette.
 * - No non-test source file may read a settings theme.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
}

describe("dark mode removed: no dark tokens in the stylesheet", () => {
  it("styles.css has no .dark block and no dark color-scheme", () => {
    const css = read("../styles.css");
    expect(css).not.toMatch(/^\.dark\s*\{/m);
    expect(css).not.toContain("color-scheme: dark");
    expect(css).toContain("color-scheme: light");
  });

  it("the dark Tailwind variant stays declared so dark: utilities still compile", () => {
    const css = read("../styles.css");
    expect(css).toContain("@custom-variant dark (&:is(.dark *));");
  });
});

describe("dark mode removed: the theme plumbing can never apply dark", () => {
  it("theme-dom.ts never toggles the dark class on", () => {
    const source = read("./theme-dom.ts");
    expect(source).toContain('classList.toggle("dark", false)');
    expect(source).toContain("classList.toggle('dark',false)");
    expect(source).not.toContain('classList.toggle("dark", true)');
    expect(source).not.toContain("classList.toggle('dark',true)");
  });

  it("theme-dom.ts never consults the system preference", () => {
    const source = read("./theme-dom.ts");
    expect(source).not.toContain("prefers-color-scheme");
    expect(source).not.toContain("matchMedia");
  });

  it("the bootstrap script never consults the system preference", () => {
    const source = read("./theme-dom.ts");
    const script = source.slice(source.indexOf("THEME_BOOTSTRAP_SCRIPT"));
    expect(script).not.toContain("prefers-color-scheme");
    expect(script).not.toContain("matchMedia");
  });

  it("resolveTheme always returns light", () => {
    const source = read("./theme-dom.ts");
    expect(source).toMatch(/mode:\s*"light"/);
    expect(source).not.toMatch(/settings\.theme/);
  });
});

describe("dark mode removed: the standalone error page is light-only", () => {
  it("error-page.ts has no dark variant and reads no cached theme", () => {
    const source = read("./error-page.ts");
    expect(source).not.toContain(":root.dark");
    expect(source).not.toContain("color-scheme: dark");
    expect(source).not.toContain("knowly.theme");
  });
});

describe("dark mode removed: no setting UI can turn it on", () => {
  it("Settings and onboarding do not import the theme picker", () => {
    expect(read("../routes/_authenticated/settings.tsx")).not.toContain("components/theme-picker");
    expect(read("../routes/_authenticated/onboarding.tsx")).not.toContain(
      "components/theme-picker",
    );
  });

  it("the command palette has no theme toggle", () => {
    const source = read("../components/command-palette.tsx");
    expect(source).not.toContain("switch theme");
    expect(source).not.toContain("settings.theme");
  });

  it("no non-test source reads a settings theme", () => {
    // The Settings type has no theme field; the only legitimate "theme"
    // words left are document/print themes and the removed-mode comments.
    expect(read("./types.ts")).not.toMatch(/^\s*theme:\s*"dark"/m);
    expect(read("./defaults.ts")).not.toContain('theme: "light"');
    expect(read("../store/knowly.tsx")).not.toContain("settings.theme");
  });
});

describe("dark mode removed: third-party toasts are light-only", () => {
  it("the Sonner wrapper forces theme=light (Sonner defaults to system)", () => {
    const source = read("../components/ui/sonner.tsx");
    expect(source).toContain('theme="light"');
  });
});
