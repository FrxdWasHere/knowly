import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EXAM_THEMES, paperThemeVars } from "@/lib/exam-print";
import {
  DOCUMENT_THEME_DESIGNS,
  documentHighlightContrast,
  documentThemeContrast,
  documentThemeStyle,
  getDocumentHighlight,
} from "@/lib/document-themes";

describe("document theme designs", () => {
  it("classic/default is Knowly Paper & Ink neo-brutalism", () => {
    const classic = DOCUMENT_THEME_DESIGNS.classic;
    expect(classic.bodyFont).toBe("var(--font-sans-family)"); // DM Sans
    expect(classic.headingFont).toBe("var(--font-display-family)"); // Space Grotesk
    expect(classic.screenPage).toBe("#fcf9f3"); // warm paper
    expect(classic.paperPage).toBe("#ffffff");
    expect(classic.screenInk).toBe("#1b1610"); // espresso ink
    expect(classic.paperInk).toBe("#1b1610");
    expect(classic.calloutRadius).toBe("0"); // square corners
    expect(classic.codeRadius).toBe("0");
    expect(classic.tableStyle).toBe("boxed");
    expect(classic.pagePattern).toContain("radial-gradient"); // dot-grid
    const theme = EXAM_THEMES.find((t) => t.id === "classic")!;
    expect(theme.accent).toBe("#c1282e"); // Coral Ink
    expect(theme.border).toBe("#1b1610");
    const style = documentThemeStyle("classic", "paper") as Record<string, string>;
    expect(style["--document-accent-2"]).toBe("#8a4ada"); // grape
    expect(style["--document-brand-lemon"]).toBe("#ffe66d");
    expect(style["--document-brand-stripe"]).toContain("var(--document-brand-lemon)");
    expect(style["--document-rule-width"]).toBe("2px");
    expect(style["--document-shadow"]).toBe("none");
    expect(style.backgroundImage).toBe("none");
    expect(style["--document-mono-font"]).toBe("var(--font-mono-family)");
  });

  it("uses Knowly ink for classic prints unless a palette is selected", () => {
    expect(paperThemeVars("classic", "theme", "#123456").accent).toBe("#c1282e");
    const palette = EXAM_THEMES.find((theme) => theme.id === "classic")!;
    expect(paperThemeVars("classic").accent).toBe(palette.accent);
  });

  it("every theme's paper accent and muted clear AA on paper", () => {
    const lum = (raw: string) => {
      const hex =
        raw.length === 4 ? `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}` : raw;
      const c = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return c[0]! * 0.2126 + c[1]! * 0.7152 + c[2]! * 0.0722;
    };
    const cr = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x! + 0.05) / (y! + 0.05);
    };
    for (const theme of EXAM_THEMES) {
      const style = documentThemeStyle(theme.id, "paper") as Record<string, string>;
      expect(
        cr(style["--document-accent"]!, style["--document-page"]!),
        theme.id,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        cr(style["--document-muted"]!, style["--document-page"]!),
        theme.id,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        cr(style["--document-muted"]!, style["--document-surface"]!),
        theme.id,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("defines a distinct interior design for every existing theme", () => {
    const themeIds = EXAM_THEMES.map((theme) => theme.id);
    const designIds = Object.keys(DOCUMENT_THEME_DESIGNS);
    const signatures = themeIds.map((id) => {
      const design = DOCUMENT_THEME_DESIGNS[id];
      return [
        design.screenPage,
        design.screenSurface,
        design.bodyFont,
        design.headingFont,
        design.titleRule,
        design.headingMarker,
        design.calloutRadius,
        design.quoteStyle,
        design.tableStyle,
        design.pagePattern,
      ].join("|");
    });

    expect(designIds.sort()).toEqual(themeIds.sort());
    expect(new Set(signatures).size).toBe(themeIds.length);
  });

  it("uses readable, theme-derived highlight colors for all themes", () => {
    const backgrounds = EXAM_THEMES.map((theme) => getDocumentHighlight(theme.id).background);

    expect(new Set(backgrounds).size).toBe(EXAM_THEMES.length);
    for (const theme of EXAM_THEMES) {
      expect(documentHighlightContrast(theme.id)).toBeGreaterThanOrEqual(4.5);
      expect(documentThemeContrast(theme.id, "screen")).toBeGreaterThanOrEqual(4.5);
      expect(documentThemeContrast(theme.id, "paper")).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("document reading: muted text stays legible in dark themes", () => {
  it("remaps text-muted-foreground to the theme's muted ink on screen", () => {
    // The lesson/module/shared readers wrap their article in
    // `.document-reading` and use `text-muted-foreground` for summaries and
    // meta — a light-theme grey that was ~2:1 on dark document themes.
    // The print papers already remap it; the screen readers must too.
    const css = readFileSync(fileURLToPath(new URL("../styles.css", import.meta.url)), "utf8");
    expect(css).toContain(".document-reading .text-muted-foreground");
    expect(css).toContain("color: var(--document-muted) !important;");
  });

  it("documentThemeStyle sets --document-muted for every theme on screen", () => {
    for (const theme of EXAM_THEMES) {
      const style = documentThemeStyle(theme.id, "screen") as unknown as Record<string, unknown>;
      expect(style["--document-muted"]).toBeTruthy();
    }
  });
});

describe("document themes in a dark app (15 Dec 2026)", () => {
  const styleOf = (theme: Parameters<typeof documentThemeStyle>[0], appDark: boolean) =>
    documentThemeStyle(theme, "screen", undefined, { appDark }) as unknown as Record<
      string,
      string
    >;

  it("derives a dark sheet for light themes when the app is dark", () => {
    for (const theme of EXAM_THEMES) {
      const dark = styleOf(theme.id, true);
      // Ink must read on the sheet surface in both app modes.
      expect(dark["--document-ink"]).toBeTruthy();
      expect(dark["--surface"]).toBe(dark["--document-surface"]);
      expect(dark["--foreground"]).toBe(dark["--document-ink"]);
      expect(dark["--muted-foreground"]).toBe(dark["--document-muted"]);
    }
    const classicDark = styleOf("classic", true);
    const classicLight = styleOf("classic", false);
    expect(classicDark["--document-page"]).not.toBe(classicLight["--document-page"]);
    expect(classicDark.backgroundColor).toBe(classicDark["--document-page"]);
  });

  it("pins app surface tokens to the document palette in light mode too", () => {
    const classic = styleOf("classic", false);
    expect(classic["--surface"]).toBe("#ffffff");
    expect(classic["--primary"]).toBeTruthy();
    expect(classic["--color-surface"]).toBe(classic["--surface"]);
  });

  it("paper mode is untouched by app darkness", () => {
    const paper = documentThemeStyle("classic", "paper", undefined, {
      appDark: true,
    }) as unknown as Record<string, string>;
    expect(paper["--document-page"]).toBe("#ffffff"); // print-safe paper
    expect(paper["--document-ink"]).toBe("#1b1610"); // espresso ink
  });
});

describe("document themes: text tokens read on every generated surface (PR #78)", () => {
  const luminance = (hex: string) => {
    const normalized =
      hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex;
    const channels = [1, 3, 5].map((index) => parseInt(normalized.slice(index, index + 2), 16));
    const linear = channels.map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return linear[0]! * 0.2126 + linear[1]! * 0.7152 + linear[2]! * 0.0722;
  };
  const contrast = (first: string, second: string) => {
    const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
    return (lighter! + 0.05) / (darker! + 0.05);
  };
  const styleOf = (
    theme: Parameters<typeof documentThemeStyle>[0],
    appDark: boolean,
    accent?: string,
  ) =>
    documentThemeStyle(theme, "screen", accent, { appDark }) as unknown as Record<string, string>;

  it("every text token is ≥4.5:1 on page, surface, surface-2 and surface-hover", () => {
    const textTokens = [
      "--foreground",
      "--muted-foreground",
      "--primary",
      "--accent",
      "--success",
      "--warning",
      "--destructive",
      "--document-accent",
    ];
    const surfaces = ["--background", "--surface", "--surface-2", "--surface-hover"];
    const accents = [undefined, "#ffffff", "#000000", "#808080", "#ffff00", "#00ff00"];
    for (const theme of EXAM_THEMES) {
      for (const appDark of [false, true]) {
        for (const accent of accents) {
          const style = styleOf(theme.id, appDark, accent);
          for (const token of textTokens) {
            for (const surface of surfaces) {
              expect(
                contrast(style[token]!, style[surface]!),
                `${theme.id} appDark=${appDark} accent=${accent} ${token} on ${surface}`,
              ).toBeGreaterThanOrEqual(4.5);
            }
          }
          // Filled-token pairs stay readable after adjustment.
          expect(
            contrast(style["--primary-foreground"]!, style["--primary"]!),
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            contrast(style["--accent-foreground"]!, style["--accent"]!),
          ).toBeGreaterThanOrEqual(4.5);
          // Hover and status labels are pinned with their fills, not
          // inherited from the app mode (terminal sheet in a light app
          // measured ~2.04:1 hover, ~1.94:1 Delete-module label).
          for (const [label, fill] of [
            ["--primary-foreground", "--primary-hover"],
            ["--destructive-foreground", "--destructive"],
            ["--destructive-foreground", "--destructive-hover"],
            ["--success-foreground", "--success"],
            ["--warning-foreground", "--warning"],
          ] as const) {
            expect(style[fill], `${theme.id} ${fill} pinned`).toBeTruthy();
            expect(
              contrast(style[label]!, style[fill]!),
              `${theme.id} appDark=${appDark} accent=${accent} ${label} on ${fill}`,
            ).toBeGreaterThanOrEqual(4.5);
            // The --color-* alias carries the same pin.
            expect(style[`--color-${fill.slice(2)}`]).toBe(style[fill]);
            expect(style[`--color-${label.slice(2)}`]).toBe(style[label]);
          }
          // Hover is also text (hover:text-primary-hover) on the sheet.
          for (const surface of surfaces) {
            expect(
              contrast(style["--primary-hover"]!, style[surface]!),
              `${theme.id} appDark=${appDark} --primary-hover on ${surface}`,
            ).toBeGreaterThanOrEqual(4.5);
            expect(
              contrast(style["--destructive-hover"]!, style[surface]!),
              `${theme.id} appDark=${appDark} --destructive-hover on ${surface}`,
            ).toBeGreaterThanOrEqual(4.5);
          }
          // The highlight pair is contrast-safe for imported accents too.
          expect(
            contrast(style["--document-highlight-ink"]!, style["--document-highlight"]!),
            `${theme.id} appDark=${appDark} accent=${accent} highlight`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it("the reported cases: dark classic primary on surface-2, white-accent highlight", () => {
    const classicDark = styleOf("classic", true);
    // No grey box: surface-2 matches the app background exactly.
    expect(classicDark["--surface-2"]).toBe("#151310");
    expect(contrast(classicDark["--primary"]!, classicDark["--surface-2"]!)).toBeGreaterThanOrEqual(
      4.5,
    );
    const whiteAccent = styleOf("classic", true, "#ffffff");
    expect(
      contrast(whiteAccent["--document-highlight-ink"]!, whiteAccent["--document-highlight"]!),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("tokens already passing on every surface keep their exact values", () => {
    const classicLight = styleOf("classic", false);
    expect(classicLight["--accent"]).toBe("#6d28d9");
    expect(classicLight["--destructive"]).toBe("#b3261e");
    // The theme-derived highlight pair was already safe and is untouched.
    expect(classicLight["--document-highlight-ink"]).toBe("#17212b");
    expect(classicLight["--document-highlight"]).toBe(getDocumentHighlight("classic").background);
  });
});

describe("document themes: no grey box in a dark app (PR #78)", () => {
  it("page, surface and surface-2 match the app dark background exactly, every theme", () => {
    for (const theme of EXAM_THEMES) {
      const dark = documentThemeStyle(theme.id, "screen", undefined, {
        appDark: true,
      }) as unknown as Record<string, string>;
      expect(dark["--document-page"], theme.id).toBe("#151310");
      expect(dark["--surface"], theme.id).toBe("#151310");
      expect(dark["--surface-2"], theme.id).toBe("#151310");
      expect(dark.backgroundColor, theme.id).toBe("#151310");
      expect(dark.backgroundImage, theme.id).toBe("none");
    }
  });

  it("light app keeps the theme paper look", () => {
    const classic = documentThemeStyle("classic", "screen", undefined, {
      appDark: false,
    }) as unknown as Record<string, string>;
    expect(classic["--document-page"]).not.toBe("#151310");
    expect(classic["--surface"]).toBe("#ffffff");
  });
});
