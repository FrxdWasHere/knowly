/**
 * Dark mode was removed: Knowly is light-only, there is no setting to turn
 * dark on, and no saved value, legacy palette, or system preference can
 * turn it on either.
 *
 * These tests assert light is the only possible outcome at the plumbing
 * level: resolveTheme always returns light (even for a settings object
 * that still carries a legacy `theme: "dark"`), applyThemeToRoot always
 * applies the light class and never the dark class (including on shared
 * /share/ views, which used to follow the system preference), and the
 * pre-hydration bootstrap script paints light from a cached theme —
 * including a cached dark theme — and never consults the system
 * preference.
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

function lightSettings(): Settings {
  return { ...DEFAULT_SETTINGS };
}

/** A settings object as an older save would carry it: theme still present. */
function legacyDarkSettings(): Settings {
  // Deliberately an invalid Settings: "dark" is no longer representable.
  return { ...DEFAULT_SETTINGS, theme: "dark" } as unknown as Settings;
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

describe("dark mode removed: theme resolution is always light", () => {
  afterEach(() => {
    restoreDom();
  });

  it("resolveTheme returns light for current settings", () => {
    expect(resolveTheme(lightSettings()).mode).toBe("light");
  });

  it("resolveTheme returns light even for a legacy dark setting", () => {
    expect(resolveTheme(legacyDarkSettings()).mode).toBe("light");
  });

  it("resolveTheme does not mutate the stored settings", () => {
    const settings = legacyDarkSettings();
    resolveTheme(settings);
    expect((settings as unknown as Record<string, unknown>).theme).toBe("dark");
  });

  it("resolveTheme preserves every non-mode field", () => {
    const settings = {
      ...lightSettings(),
      highContrast: true,
      fontScale: 1.5,
      radius: 2,
      animationSpeed: 0.25,
    };
    const resolved = resolveTheme(settings);
    expect(resolved).toMatchObject({
      mode: "light",
      highContrast: true,
      fontScale: 1.5,
      radius: 2,
      animationSpeed: 0.25,
    });
  });

  it("applyThemeToRoot applies the light class (never dark)", () => {
    const { root } = installFakeDom("/", false);
    applyThemeToRoot(lightSettings());
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("applyThemeToRoot applies light even for a legacy dark setting", () => {
    const { root } = installFakeDom("/", false);
    applyThemeToRoot(legacyDarkSettings());
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("applyThemeToRoot still applies comfort flags and size settings", () => {
    const { root } = installFakeDom("/", false);
    applyThemeToRoot({
      ...lightSettings(),
      highContrast: true,
      colorblindPalette: true,
      reducedMotion: true,
      focusIndicators: true,
      buttonSize: "lg",
      fontScale: 1.25,
      radius: 1.5,
      animationSpeed: 0.5,
    });
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
    expect(root.classList.contains("contrast-high")).toBe(true);
    expect(root.classList.contains("colorblind")).toBe(true);
    expect(root.classList.contains("reduce-motion")).toBe(true);
    expect(root.classList.contains("focus-strong")).toBe(true);
    expect(root.dataset.btn).toBe("lg");
    expect(root.style.values.get("--font-scale")).toBe("1.25");
    expect(root.style.values.get("--radius")).toBe("1.5rem");
    expect(root.style.values.get("--speed")).toBe("0.5");
  });
});

describe("dark mode removed: shared (/share/) views are light too", () => {
  afterEach(() => {
    restoreDom();
  });

  it("applies light on a shared view even when the system prefers dark", () => {
    const { root } = installFakeDom("/share/abc123", true);
    applyThemeToRoot(lightSettings());
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("applies light on a shared view for a legacy dark setting", () => {
    const { root } = installFakeDom("/share/abc123", true);
    applyThemeToRoot(legacyDarkSettings());
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("applies light on a shared view without matchMedia", () => {
    const { root } = installFakeDom("/share/abc123", true, false);
    applyThemeToRoot(legacyDarkSettings());
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });
});

describe("dark mode removed: bootstrap script paints light before hydration", () => {
  afterEach(() => {
    restoreDom();
  });

  it("never consults the system preference", () => {
    expect(THEME_BOOTSTRAP_SCRIPT).not.toContain("prefers-color-scheme");
    expect(THEME_BOOTSTRAP_SCRIPT).not.toContain("matchMedia");
  });

  it("ignores a cached dark theme (no flash of dark first frame)", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({ ...resolveTheme(lightSettings()), mode: "dark" }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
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
        ...resolveTheme(lightSettings()),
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
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
    expect(root.classList.contains("contrast-high")).toBe(true);
    expect(root.classList.contains("reduce-motion")).toBe(true);
    expect(root.dataset.btn).toBe("lg");
    expect(root.style.values.get("--font-scale")).toBe("1.25");
    expect(root.style.values.get("--radius")).toBe("1.5rem");
    expect(root.style.values.get("--speed")).toBe("0.5");
  });

  it("paints light on shared views even when the system prefers dark", () => {
    const { root } = installFakeDom("/share/abc123", true);
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("does nothing (and does not throw) with no cached theme", () => {
    const { root } = installFakeDom("/", false);
    expect(() => (0, eval)(THEME_BOOTSTRAP_SCRIPT)).not.toThrow();
    // The bootstrap now always applies light, even with no cache.
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("does nothing (and does not throw) with a corrupt cached theme", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(THEME_CACHE_KEY, "{not json");
    expect(() => (0, eval)(THEME_BOOTSTRAP_SCRIPT)).not.toThrow();
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });
});

describe("Potato Mode: barebones setting", () => {
  afterEach(() => {
    restoreDom();
  });

  function potatoSettings(): Settings {
    return { ...DEFAULT_SETTINGS, potatoMode: true };
  }

  it("is off by default", () => {
    expect(DEFAULT_SETTINGS.potatoMode).toBe(false);
    expect(resolveTheme(lightSettings()).potatoMode).toBe(false);
  });

  it("resolveTheme reports potatoMode when set", () => {
    expect(resolveTheme(potatoSettings()).potatoMode).toBe(true);
  });

  it("resolveTheme forces reducedMotion on when Potato Mode is on", () => {
    // Potato Mode switches motion off as part of going barebones, even if
    // the user never touched the Reduced motion toggle.
    expect(resolveTheme({ ...potatoSettings(), reducedMotion: false }).reducedMotion).toBe(true);
  });

  it("resolveTheme does not force reducedMotion when Potato Mode is off", () => {
    expect(resolveTheme({ ...lightSettings(), reducedMotion: false }).reducedMotion).toBe(false);
  });

  it("resolveTheme treats a missing potatoMode (old save) as off", () => {
    const oldSave = { ...lightSettings(), potatoMode: undefined as unknown as boolean };
    expect(resolveTheme(oldSave).potatoMode).toBe(false);
    expect(resolveTheme(oldSave).reducedMotion).toBe(false);
  });

  it("applyThemeToRoot toggles the potato-mode class and forces reduce-motion", () => {
    const { root } = installFakeDom("/", false);
    applyThemeToRoot(potatoSettings());
    expect(root.classList.contains("potato-mode")).toBe(true);
    expect(root.classList.contains("reduce-motion")).toBe(true);
  });

  it("applyThemeToRoot removes the potato-mode class when it is turned off", () => {
    const { root } = installFakeDom("/", false);
    applyThemeToRoot(potatoSettings());
    expect(root.classList.contains("potato-mode")).toBe(true);
    applyThemeToRoot(lightSettings());
    expect(root.classList.contains("potato-mode")).toBe(false);
    expect(root.classList.contains("reduce-motion")).toBe(false);
  });

  it("composes with light mode: light and potato-mode at once", () => {
    const { root } = installFakeDom("/", false);
    // Even a legacy dark setting plus Potato Mode resolves to light.
    applyThemeToRoot({ ...legacyDarkSettings(), potatoMode: true });
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
    expect(root.classList.contains("potato-mode")).toBe(true);
  });

  it("bootstrap script paints a cached Potato Mode before hydration", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({ ...resolveTheme(potatoSettings()), mode: "light" }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("potato-mode")).toBe(true);
    expect(root.classList.contains("reduce-motion")).toBe(true);
    expect(root.classList.contains("light")).toBe(true);
  });

  it("bootstrap script does not add potato-mode for a cached theme without it", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({ ...resolveTheme(lightSettings()), mode: "light" }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("potato-mode")).toBe(false);
  });
});
