/**
 * Bug-bash 1, bug 5 — REPAIRED, not disabled (Fred's override of bugfix.md
 * 2.5 / tasks 3.5, which said to disable dark mode entirely).
 *
 * These tests assert dark mode WORKS end to end at the plumbing level:
 * a dark preference resolves to dark, applyThemeToRoot applies the dark
 * class, shared (/share/) views follow the system preference, and the
 * pre-hydration bootstrap script honours a cached dark theme (and the
 * system preference on shared views) so the first paint is already dark.
 *
 * The vitest environment is node (no jsdom), so the DOM is faked with a
 * minimal document/window/localStorage stand-in.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "./defaults";
import {
  THEME_BOOTSTRAP_SCRIPT,
  THEME_CACHE_KEY,
  applyThemeToRoot,
  resolveTheme,
} from "./theme-dom";
import type { Settings } from "./types";

function darkSettings(): Settings {
  return { ...DEFAULT_SETTINGS, theme: "dark" };
}

function lightSettings(): Settings {
  return { ...DEFAULT_SETTINGS, theme: "light" };
}

interface FakeStyle {
  setProperty: (name: string, value: string) => void;
  removeProperty: (name: string) => void;
  values: Map<string, string>;
}

interface FakeRoot {
  classList: {
    toggle: (name: string, force?: boolean) => void;
    contains: (name: string) => boolean;
  };
  dataset: Record<string, string>;
  style: FakeStyle;
  classes: Set<string>;
}

function makeFakeRoot(): FakeRoot {
  const classes = new Set<string>();
  const values = new Map<string, string>();
  return {
    classes,
    classList: {
      toggle: (name: string, force?: boolean) => {
        if (force === undefined) {
          if (classes.has(name)) classes.delete(name);
          else classes.add(name);
        } else if (force) {
          classes.add(name);
        } else {
          classes.delete(name);
        }
      },
      contains: (name: string) => classes.has(name),
    },
    dataset: {},
    style: {
      values,
      setProperty: (name: string, value: string) => {
        values.set(name, value);
      },
      removeProperty: (name: string) => {
        values.delete(name);
      },
    },
  };
}

function makeFakeStorage() {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

const g = globalThis as unknown as Record<string, unknown>;
let savedDocument: unknown;
let savedWindow: unknown;
let savedLocation: unknown;
let savedLocalStorage: unknown;

function installFakeDom(pathname: string, prefersDark: boolean, withMatchMedia = true) {
  const root = makeFakeRoot();
  const storage = makeFakeStorage();
  savedDocument = g.document;
  savedWindow = g.window;
  savedLocation = g.location;
  savedLocalStorage = g.localStorage;
  g.document = { documentElement: root };
  g.window = {
    location: { pathname },
    ...(withMatchMedia ? { matchMedia: () => ({ matches: prefersDark }) } : {}),
    localStorage: storage,
  };
  g.location = { pathname };
  g.localStorage = storage;
  return { root, storage };
}

function restoreDom() {
  g.document = savedDocument;
  g.window = savedWindow;
  g.location = savedLocation;
  g.localStorage = savedLocalStorage;
}

describe("bug 5 (repaired): a dark preference resolves to dark", () => {
  afterEach(() => {
    restoreDom();
  });

  it("resolveTheme maps a dark preference to dark mode", () => {
    expect(resolveTheme(darkSettings()).mode).toBe("dark");
  });

  it("resolveTheme maps a light preference to light mode", () => {
    expect(resolveTheme(lightSettings()).mode).toBe("light");
  });

  it("applyThemeToRoot applies the dark class (not light) for a dark preference", () => {
    const { root } = installFakeDom("/", false);
    applyThemeToRoot(darkSettings());
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("light")).toBe(false);
  });

  it("applyThemeToRoot applies the light class for a light preference", () => {
    const { root } = installFakeDom("/", false);
    applyThemeToRoot(lightSettings());
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("applyThemeToRoot still applies comfort flags and size settings in dark mode", () => {
    const { root } = installFakeDom("/", false);
    applyThemeToRoot({
      ...darkSettings(),
      highContrast: true,
      colorblindPalette: true,
      reducedMotion: true,
      focusIndicators: true,
      buttonSize: "lg",
      fontScale: 1.25,
      radius: 1.5,
      animationSpeed: 0.5,
    });
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("contrast-high")).toBe(true);
    expect(root.classList.contains("colorblind")).toBe(true);
    expect(root.classList.contains("reduce-motion")).toBe(true);
    expect(root.classList.contains("focus-strong")).toBe(true);
    expect(root.dataset.btn).toBe("lg");
    expect(root.style.values.get("--font-scale")).toBe("1.25");
    expect(root.style.values.get("--radius")).toBe("1.5rem");
    expect(root.style.values.get("--speed")).toBe("0.5");
  });

  it("resolveTheme preserves every non-mode field for a dark preference", () => {
    const settings = {
      ...darkSettings(),
      highContrast: true,
      fontScale: 1.5,
      radius: 2,
      animationSpeed: 0.25,
    };
    const resolved = resolveTheme(settings);
    expect(resolved).toMatchObject({
      mode: "dark",
      highContrast: true,
      fontScale: 1.5,
      radius: 2,
      animationSpeed: 0.25,
    });
  });

  it("resolveTheme does not mutate the stored settings", () => {
    const settings = darkSettings();
    resolveTheme(settings);
    expect(settings.theme).toBe("dark");
  });
});

describe("bug 5 (repaired): shared (/share/) views follow the system preference", () => {
  afterEach(() => {
    restoreDom();
  });

  it("applies dark on a shared view when the system prefers dark", () => {
    const { root } = installFakeDom("/share/abc123", true);
    // Even a light stored preference must not win on a shared view:
    // shared links are opened by recipients, so the system sets the mode.
    applyThemeToRoot(lightSettings());
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("light")).toBe(false);
  });

  it("applies light on a shared view when the system prefers light", () => {
    const { root } = installFakeDom("/share/abc123", false);
    applyThemeToRoot(darkSettings());
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("falls back to the stored preference on a shared view without matchMedia", () => {
    const { root } = installFakeDom("/share/abc123", true, false);
    applyThemeToRoot(darkSettings());
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("light")).toBe(false);
  });

  it("a non-shared route never follows the system preference", () => {
    const { root } = installFakeDom("/dashboard", true);
    applyThemeToRoot(lightSettings());
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });
});

describe("bug 5 (repaired): bootstrap script paints the cached theme before hydration", () => {
  afterEach(() => {
    restoreDom();
  });

  it("honours a cached dark theme (no flash of light first frame)", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({ ...resolveTheme(darkSettings()), mode: "dark" }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("light")).toBe(false);
  });

  it("honours a cached light theme", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({ ...resolveTheme(lightSettings()), mode: "light" }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("still applies cached comfort flags with a cached dark theme", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({
        ...resolveTheme(darkSettings()),
        mode: "dark",
        highContrast: true,
        reducedMotion: true,
        buttonSize: "lg",
        fontScale: 1.25,
        radius: 1.5,
        animationSpeed: 0.5,
      }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("contrast-high")).toBe(true);
    expect(root.classList.contains("reduce-motion")).toBe(true);
    expect(root.dataset.btn).toBe("lg");
    expect(root.style.values.get("--font-scale")).toBe("1.25");
    expect(root.style.values.get("--radius")).toBe("1.5rem");
    expect(root.style.values.get("--speed")).toBe("0.5");
  });

  it("follows the system preference on shared views (dark system)", () => {
    const { root } = installFakeDom("/share/abc123", true);
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("light")).toBe(false);
  });

  it("follows the system preference on shared views (light system)", () => {
    const { root } = installFakeDom("/share/abc123", false);
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("does nothing (and does not throw) with no cached theme", () => {
    const { root } = installFakeDom("/", false);
    expect(() => (0, eval)(THEME_BOOTSTRAP_SCRIPT)).not.toThrow();
    expect(root.classList.contains("dark")).toBe(false);
    expect(root.classList.contains("light")).toBe(false);
  });

  it("does nothing (and does not throw) with a corrupt cached theme", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(THEME_CACHE_KEY, "{not json");
    expect(() => (0, eval)(THEME_BOOTSTRAP_SCRIPT)).not.toThrow();
    expect(root.classList.contains("dark")).toBe(false);
    expect(root.classList.contains("light")).toBe(false);
  });
});

describe("bug 5 preservation: light theme and theme plumbing unchanged", () => {
  beforeEach(() => {
    installFakeDom("/", false);
  });

  afterEach(() => {
    restoreDom();
  });

  it("resolveTheme still resolves a light preference to light", () => {
    expect(resolveTheme(lightSettings()).mode).toBe("light");
  });

  it("applyThemeToRoot still applies light for a light preference", () => {
    const { root } = installFakeDom("/", false);
    applyThemeToRoot(lightSettings());
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });
});
