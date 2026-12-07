/**
 * Dark mode is back: the app offers light / dark / system, resolved in
 * theme-dom.ts. These tests assert the plumbing at that level:
 * resolveTheme resolves each setting (system via matchMedia, garbage and
 * missing values fall back to light), applyThemeToRoot applies the right
 * class, shared (/share/, /share-preview/) views follow the shared-view
 * rule (explicit toggle, else light — never the viewer's setting or OS),
 * and the pre-hydration bootstrap script paints the resolved theme from
 * the cache with no flash of the wrong theme.
 *
 * The vitest environment is node (no jsdom), so the DOM is faked with a
 * minimal document/window/localStorage stand-in.
 */
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "./defaults";
import {
  SHARED_THEME_CACHE_KEY,
  THEME_BOOTSTRAP_SCRIPT,
  THEME_CACHE_KEY,
  THEME_CHANGE_EVENT,
  applyThemeToRoot,
  resolveTheme,
} from "./theme-dom";
import type { Settings } from "./types";

function lightSettings(): Settings {
  return { ...DEFAULT_SETTINGS };
}

function darkSettings(): Settings {
  return { ...DEFAULT_SETTINGS, theme: "dark" };
}

function systemSettings(): Settings {
  return { ...DEFAULT_SETTINGS, theme: "system" };
}

/** A settings object carrying a value no known mode names. */
function garbageSettings(): Settings {
  return { ...DEFAULT_SETTINGS, theme: "midnight" } as unknown as Settings;
}

/** A settings object from before the theme setting existed. */
function missingThemeSettings(): Settings {
  const { theme: _dropped, ...rest } = DEFAULT_SETTINGS;
  return rest as Settings;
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
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const fakeWindow = {
    location: { pathname },
    ...(withMatchMedia ? { matchMedia: () => ({ matches: prefersDark }) } : {}),
    localStorage: storage,
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      const set = listeners.get(type) ?? new Set<(event: unknown) => void>();
      set.add(fn);
      listeners.set(type, set);
    },
    removeEventListener: (type: string, fn: (event: unknown) => void) => {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent: (event: { type: string }) => {
      listeners.get(event.type)?.forEach((fn) => fn(event));
      return true;
    },
  };
  savedDocument = g.document;
  savedWindow = g.window;
  savedLocation = g.location;
  savedLocalStorage = g.localStorage;
  g.document = { documentElement: root };
  g.window = fakeWindow;
  g.location = { pathname };
  g.localStorage = storage;
  return { root, storage, window: fakeWindow };
}

function restoreDom() {
  g.document = savedDocument;
  g.window = savedWindow;
  g.location = savedLocation;
  g.localStorage = savedLocalStorage;
}

describe("theme resolution", () => {
  afterEach(() => {
    restoreDom();
  });

  it("resolveTheme returns light for light settings", () => {
    const resolved = resolveTheme(lightSettings());
    expect(resolved.mode).toBe("light");
    expect(resolved.theme).toBe("light");
  });

  it("resolveTheme returns dark for dark settings", () => {
    const resolved = resolveTheme(darkSettings());
    expect(resolved.mode).toBe("dark");
    expect(resolved.theme).toBe("dark");
  });

  it("resolveTheme resolves system to dark when the OS prefers dark", () => {
    installFakeDom("/", true);
    const resolved = resolveTheme(systemSettings());
    expect(resolved.mode).toBe("dark");
    expect(resolved.theme).toBe("system");
  });

  it("resolveTheme resolves system to light when the OS prefers light", () => {
    installFakeDom("/", false);
    const resolved = resolveTheme(systemSettings());
    expect(resolved.mode).toBe("light");
    expect(resolved.theme).toBe("system");
  });

  it("resolveTheme resolves system to light without matchMedia", () => {
    installFakeDom("/", true, false);
    expect(resolveTheme(systemSettings()).mode).toBe("light");
  });

  it("resolveTheme falls back to light for a garbage setting", () => {
    expect(resolveTheme(garbageSettings()).mode).toBe("light");
    expect(resolveTheme(garbageSettings()).theme).toBe("light");
  });

  it("resolveTheme falls back to light when the setting is missing", () => {
    expect(resolveTheme(missingThemeSettings()).mode).toBe("light");
  });

  it("resolveTheme does not mutate the stored settings", () => {
    const settings = darkSettings();
    resolveTheme(settings);
    expect(settings.theme).toBe("dark");
  });

  it("resolveTheme preserves every non-mode field", () => {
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
      theme: "dark",
      highContrast: true,
      fontScale: 1.5,
      radius: 2,
      animationSpeed: 0.25,
    });
  });

  it("applyThemeToRoot applies the dark class for dark settings", () => {
    const { root } = installFakeDom("/", false);
    applyThemeToRoot(darkSettings());
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("light")).toBe(false);
  });

  it("applyThemeToRoot applies the light class for light settings", () => {
    const { root } = installFakeDom("/", false);
    applyThemeToRoot(lightSettings());
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("applyThemeToRoot resolves system from the OS preference", () => {
    const { root } = installFakeDom("/", true);
    applyThemeToRoot(systemSettings());
    expect(root.classList.contains("dark")).toBe(true);
  });

  it("applyThemeToRoot dispatches the applied mode for subscribers (e.g. toasts)", () => {
    const { window: fakeWindow } = installFakeDom("/", false);
    const seen: unknown[] = [];
    fakeWindow.addEventListener(THEME_CHANGE_EVENT, (event) => {
      seen.push((event as CustomEvent<{ mode?: unknown }>).detail?.mode);
    });
    applyThemeToRoot(darkSettings());
    applyThemeToRoot(lightSettings());
    expect(seen).toEqual(["dark", "light"]);
  });

  it("applyThemeToRoot still applies comfort flags and size settings in dark", () => {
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
});

describe("applyThemeToRoot persists the choice", () => {
  it("toggling light -> dark writes the cache with the dark choice", async () => {
    const { root, storage } = installFakeDom("/", false);
    applyThemeToRoot(lightSettings());
    await new Promise((resolve) => setTimeout(resolve, 0));
    const lightCache = JSON.parse(
      storage.store.get(THEME_CACHE_KEY) ?? "null",
    ) as { theme?: unknown; mode?: unknown } | null;
    expect(lightCache?.theme).toBe("light");
    expect(lightCache?.mode).toBe("light");
    expect(root.classList.contains("dark")).toBe(false);
    applyThemeToRoot(darkSettings());
    await new Promise((resolve) => setTimeout(resolve, 0));
    const darkCache = JSON.parse(
      storage.store.get(THEME_CACHE_KEY) ?? "null",
    ) as { theme?: unknown; mode?: unknown } | null;
    expect(darkCache?.theme).toBe("dark");
    expect(darkCache?.mode).toBe("dark");
    expect(root.classList.contains("dark")).toBe(true);
  });

  it("a system choice persists as system, not as the resolved value", async () => {
    const { root, storage } = installFakeDom("/", true);
    applyThemeToRoot(systemSettings());
    await new Promise((resolve) => setTimeout(resolve, 0));
    const cache = JSON.parse(storage.store.get(THEME_CACHE_KEY) ?? "null") as {
      theme?: unknown;
      mode?: unknown;
    } | null;
    // The bootstrap re-resolves "system" against the OS on every load
    // instead of freezing the last resolved value.
    expect(cache?.theme).toBe("system");
    expect(cache?.mode).toBe("dark");
    expect(root.classList.contains("dark")).toBe(true);
  });
});

describe("shared views follow the shared-view rule, not the app setting", () => {
  afterEach(() => {
    restoreDom();
  });

  it("applies light on a shared view for dark settings, even on a dark OS", () => {
    const { root } = installFakeDom("/share/abc123", true);
    applyThemeToRoot(darkSettings());
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("applies light on a shared view for system settings on a dark OS", () => {
    const { root } = installFakeDom("/share/abc123", true);
    applyThemeToRoot(systemSettings());
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("applies light on the share preview for dark settings", () => {
    const { root } = installFakeDom("/share-preview/xyz", true);
    applyThemeToRoot(darkSettings());
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("honours an explicit dark toggle on a shared view", () => {
    const { root, storage } = installFakeDom("/share/abc123", true);
    storage.setItem(SHARED_THEME_CACHE_KEY, "dark");
    applyThemeToRoot(lightSettings());
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("light")).toBe(false);
  });

  it("honours an explicit light toggle on a shared view", () => {
    const { root, storage } = installFakeDom("/share/abc123", true);
    storage.setItem(SHARED_THEME_CACHE_KEY, "light");
    applyThemeToRoot(darkSettings());
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });
});

describe("bootstrap script paints the resolved theme before hydration", () => {
  afterEach(() => {
    restoreDom();
  });

  it("consults the system preference for a cached system theme", () => {
    expect(THEME_BOOTSTRAP_SCRIPT).toContain("prefers-color-scheme");
    expect(THEME_BOOTSTRAP_SCRIPT).toContain("matchMedia");
  });

  it("honours a cached dark theme", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({ ...resolveTheme(darkSettings()), mode: "dark", theme: "dark" }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("light")).toBe(false);
  });

  it("honours a cached light theme", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({ ...resolveTheme(lightSettings()), mode: "light", theme: "light" }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("resolves a cached system theme against the OS (dark)", () => {
    const { root, storage } = installFakeDom("/", true);
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({ ...resolveTheme(lightSettings()), mode: "light", theme: "system" }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("dark")).toBe(true);
  });

  it("resolves a cached system theme against the OS (light)", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({ ...resolveTheme(lightSettings()), mode: "light", theme: "system" }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("ignores a v1 cached dark theme (only its comfort flags survive)", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(
      "knowly.theme.v1",
      JSON.stringify({
        ...resolveTheme(lightSettings()),
        mode: "dark",
        highContrast: true,
      }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
    expect(root.classList.contains("contrast-high")).toBe(true);
  });

  it("still applies cached comfort flags with a cached dark theme", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({
        ...resolveTheme(darkSettings()),
        mode: "dark",
        theme: "dark",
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

  it("paints light on shared views even with a cached dark theme and a dark OS", () => {
    const { root, storage } = installFakeDom("/share/abc123", true);
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({ ...resolveTheme(darkSettings()), mode: "dark", theme: "dark" }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("paints dark on a shared view with an explicit dark toggle", () => {
    const { root, storage } = installFakeDom("/share/abc123", false);
    storage.setItem(SHARED_THEME_CACHE_KEY, "dark");
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("dark")).toBe(true);
  });

  it("does nothing (and does not throw) with no cached theme", () => {
    const { root } = installFakeDom("/", false);
    expect(() => (0, eval)(THEME_BOOTSTRAP_SCRIPT)).not.toThrow();
    // With no cache the default is light.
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
    applyThemeToRoot({ ...lightSettings(), potatoMode: true });
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
    expect(root.classList.contains("potato-mode")).toBe(true);
  });

  it("composes with dark mode: dark and potato-mode at once", () => {
    const { root } = installFakeDom("/", false);
    applyThemeToRoot({ ...darkSettings(), potatoMode: true });
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("light")).toBe(false);
    expect(root.classList.contains("potato-mode")).toBe(true);
  });

  it("bootstrap script paints a cached Potato Mode before hydration", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({ ...resolveTheme(potatoSettings()), mode: "light", theme: "light" }),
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
      JSON.stringify({ ...resolveTheme(lightSettings()), mode: "light", theme: "light" }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("potato-mode")).toBe(false);
  });
});
