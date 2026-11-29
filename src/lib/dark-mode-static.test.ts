/**
 * Bug-bash 1, bug 5 — static guards for the dark-mode repairs that live in
 * markup and stylesheets rather than in theme-dom.ts (which has its own
 * behavioural tests). These scan the source for the exact defect patterns
 * found in the runthrough, so a future edit that reintroduces one fails here:
 *
 * - Landing page: a lemon hover wash (`hover:bg-[#FFE66D]`) with cream
 *   inherited text in dark mode is unreadable — every such hover must also
 *   switch the text to black.
 * - Landing page: structural black rules must have a dark variant, or the
 *   section dividers vanish on the dark background.
 * - styles.css: the app must declare `color-scheme` per theme, or native
 *   controls and scrollbars stay light in dark mode.
 * - error-page.ts: the standalone dark error page must keep a dark
 *   background with light text and a dark (not cream) hard shadow.
 * - Study review badge: white glyphs sit on semantic backgrounds that go
 *   light in dark mode, so the glyphs need a dark-mode ink.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
}

/** Every double-quoted className literal in a source file. */
function classLiterals(source: string): string[] {
  const out: string[] = [];
  for (const match of source.matchAll(/className="([^"]+)"/g)) out.push(match[1]);
  for (const match of source.matchAll(/className=\{`([^`]+)`\}/g)) out.push(match[1]);
  return out;
}

function blockBody(css: string, selector: string): string {
  const match = css.match(new RegExp(`${selector.replace(".", "\\.")}\\s*\\{([\\s\\S]*?)\\n\\}`));
  if (!match) throw new Error(`no ${selector} block found`);
  return match[1];
}

function oklchLightness(value: string): number {
  const match = value.match(/oklch\(\s*([0-9.]+)/);
  if (!match) throw new Error(`not an oklch value: ${value}`);
  return Number(match[1]);
}

describe("bug 5 (repaired): landing page hover washes stay readable in dark", () => {
  it("every lemon hover wash also switches the text to black", () => {
    const literals = classLiterals(read("../routes/index.tsx"));
    const washes = literals.filter((c) => c.includes("hover:bg-[#FFE66D]"));
    expect(washes.length).toBeGreaterThan(0);
    for (const wash of washes) {
      expect(wash).toContain("hover:text-black");
    }
  });

  it("structural black rules carry a dark variant", () => {
    // Only the real landing page: DashboardPreview below is a deliberate
    // light-mode product mockup, and its internal black rules are correct
    // on its white cards.
    const source = read("../routes/index.tsx").split("function DashboardPreview")[0];
    const literals = classLiterals(source);
    // White surfaces that flip to a theme surface in dark (menu button,
    // footer) must also flip their black rule to the theme border.
    const flipped = literals.filter(
      (c) => c.includes("bg-white") && c.includes("dark:bg-surface"),
    );
    expect(flipped.length).toBeGreaterThan(0);
    for (const literal of flipped) {
      expect(literal).toContain("dark:border-border");
    }
    // The tool-row left accent must stay visible in dark.
    const accents = literals.filter((c) => c.includes("border-black/20"));
    expect(accents.length).toBeGreaterThan(0);
    for (const literal of accents) {
      expect(literal).toContain("dark:border-");
    }
  });
});

describe("bug 5 (repaired): stylesheets declare color-scheme per theme", () => {
  it(":root is light and .dark is dark", () => {
    const css = read("../styles.css");
    expect(blockBody(css, ":root")).toContain("color-scheme: light");
    expect(blockBody(css, ".dark")).toContain("color-scheme: dark");
  });
});

describe("bug 5 (repaired): standalone dark error page stays readable", () => {
  it("dark error page has a dark background, light text and a dark shadow", () => {
    const source = read("./error-page.ts");
    const dark = blockBody(source, ":root.dark");
    const bg = dark.match(/--background:\s*([^;]+);/)?.[1] ?? "";
    const fg = dark.match(/--foreground:\s*([^;]+);/)?.[1] ?? "";
    const shadow = dark.match(/--shadow:\s*([^;]+);/)?.[1] ?? "";
    expect(oklchLightness(bg)).toBeLessThan(0.3);
    expect(oklchLightness(fg)).toBeGreaterThan(0.8);
    expect(oklchLightness(shadow)).toBeLessThan(0.3);
  });
});

describe("bug 5 (repaired): review badge glyphs stay readable in dark", () => {
  it("the white correctness glyph also sets a dark-mode ink", () => {
    const source = read("../routes/_authenticated/study.$deckId.tsx");
    // The badge classes are a bare string inside cn(...), not a className
    // literal, so scan every double-quoted string instead.
    const quoted = [...source.matchAll(/"([^"]*text-white[^"]*)"/g)].map((m) => m[1]);
    expect(quoted.length).toBeGreaterThan(0);
    for (const badge of quoted) {
      // The badge sits on bg-success / bg-destructive / bg-muted-foreground,
      // all of which go light in dark mode — so the glyph must go dark too.
      expect(badge).toContain("dark:text-");
    }
  });
});
