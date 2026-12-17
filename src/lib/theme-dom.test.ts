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
  POTATO_MODE_KEY,
  clearDevicePotatoMode,
  getDevicePotatoMode,
  refreshDevicePotatoMode,
  setDevicePotatoMode,
  FONT_SCALE_DEFAULT,
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
  DEVICE_THEME_KEY,
  SHARED_THEME_CACHE_KEY,
  clearDeviceThemeMode,
  effectiveThemeMode,
  getDeviceThemeMode,
  refreshDeviceThemeMode,
  setDeviceThemeMode,
  THEME_BOOTSTRAP_SCRIPT,
  THEME_CACHE_KEY,
  THEME_CHANGE_EVENT,
  applyThemeToRoot,
  clampFontScale,
  fontScalePercent,
  resolveTheme,
  stepFontScale,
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

/**
 * A minimal IndexedDB stand-in: just enough for @/lib/storage to take its
 * IndexedDB path (open -> transaction -> put/delete) and record writes.
 * With this installed, storage.setItem never touches localStorage, so a
 * localStorage assertion cannot pass via the fallback path.
 */
function makeFakeIndexedDb() {
  const puts = new Map<string, string>();
  const deletes: string[] = [];
  const request = <T>(result: T) => {
    const req: { result: T; onsuccess?: () => void; onerror?: () => void } = { result };
    queueMicrotask(() => req.onsuccess?.());
    return req;
  };
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => ({}),
    transaction: () => ({
      objectStore: () => ({
        put: (value: string, key: string) => {
          puts.set(key, value);
          return request(undefined);
        },
        delete: (key: string) => {
          deletes.push(key);
          return request(undefined);
        },
      }),
    }),
    close: () => {},
  };
  return { puts, deletes, open: () => request(db) };
}

const g = globalThis as unknown as Record<string, unknown>;
let savedDocument: unknown;
let savedWindow: unknown;
let savedLocation: unknown;
let savedLocalStorage: unknown;

function installFakeDom(pathname: string, prefersDark: boolean, withMatchMedia = true) {
  const root = makeFakeRoot();
  const storage = makeFakeStorage();
  // applyThemeToRoot and the bootstrap script both look up the
  // theme-color meta; without querySelector the optional chain never
  // gets a chance to guard anything and the call throws.
  const themeColorAttrs = new Map<string, string>();
  const themeColorMeta = {
    setAttribute: (name: string, value: string) => {
      themeColorAttrs.set(name, value);
    },
    getAttribute: (name: string) => themeColorAttrs.get(name) ?? null,
  };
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
  g.document = {
    documentElement: root,
    querySelector: (selector: string) =>
      selector === 'meta[name="theme-color"]' ? themeColorMeta : null,
  };
  g.window = fakeWindow;
  g.location = { pathname };
  g.localStorage = storage;
  return { root, storage, window: fakeWindow, themeColorMeta };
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

  it("resolveTheme preserves every non-mode field (clamping fontScale to the slider range)", () => {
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
      fontScale: FONT_SCALE_MAX,
      radius: 2,
      animationSpeed: 0.25,
    });
  });

  it("applyThemeToRoot applies the dark class for dark settings", () => {
    const { root, themeColorMeta } = installFakeDom("/", false);
    applyThemeToRoot(darkSettings());
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("light")).toBe(false);
    expect(themeColorMeta.getAttribute("content")).toBe("#151310");
  });

  it("applyThemeToRoot applies the light class for light settings", () => {
    const { root, themeColorMeta } = installFakeDom("/", false);
    applyThemeToRoot(lightSettings());
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
    expect(themeColorMeta.getAttribute("content")).toBe("#FCF9F3");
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

describe("app font scale (fontScale)", () => {
  it("clampFontScale keeps in-range values and falls back for garbage", () => {
    expect(clampFontScale(1)).toBe(1);
    expect(clampFontScale(FONT_SCALE_DEFAULT)).toBe(1);
    expect(clampFontScale(1.2)).toBe(1.2);
    expect(clampFontScale(FONT_SCALE_MIN)).toBe(FONT_SCALE_MIN);
    expect(clampFontScale(FONT_SCALE_MAX)).toBe(FONT_SCALE_MAX);
    expect(clampFontScale(Number.NaN)).toBe(1);
    expect(clampFontScale("big")).toBe(1);
    expect(clampFontScale(null)).toBe(1);
    expect(clampFontScale(undefined)).toBe(1);
  });

  it("clampFontScale clamps out-of-range values to the slider range", () => {
    expect(clampFontScale(0.5)).toBe(FONT_SCALE_MIN);
    expect(clampFontScale(0)).toBe(FONT_SCALE_MIN);
    expect(clampFontScale(-1)).toBe(FONT_SCALE_MIN);
    expect(clampFontScale(1.5)).toBe(FONT_SCALE_MAX);
    expect(clampFontScale(2)).toBe(FONT_SCALE_MAX);
    expect(clampFontScale(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it("stepFontScale steps ±5% and never leaves the range or drifts", () => {
    expect(stepFontScale(1, 1)).toBe(1.05);
    expect(stepFontScale(1, -1)).toBe(0.95);
    expect(stepFontScale(FONT_SCALE_MAX, 1)).toBe(FONT_SCALE_MAX);
    expect(stepFontScale(FONT_SCALE_MIN, -1)).toBe(FONT_SCALE_MIN);
    // Ten +5% taps from 100% land exactly on 130%, not 1.3000000000000002.
    let value = 1;
    for (let i = 0; i < 10; i++) value = stepFontScale(value, 1);
    expect(value).toBe(1.3);
    let down = 1;
    for (let i = 0; i < 3; i++) down = stepFontScale(down, -1);
    expect(down).toBe(0.85);
  });

  it("fontScalePercent renders whole percents", () => {
    expect(fontScalePercent(1)).toBe("100%");
    expect(fontScalePercent(0.85)).toBe("85%");
    expect(fontScalePercent(1.3)).toBe("130%");
    expect(fontScalePercent(1.15)).toBe("115%");
    expect(fontScalePercent(2)).toBe("130%");
  });

  it("resolveTheme clamps an out-of-range fontScale", () => {
    expect(resolveTheme({ ...lightSettings(), fontScale: 1.5 }).fontScale).toBe(FONT_SCALE_MAX);
    expect(resolveTheme({ ...lightSettings(), fontScale: 0.5 }).fontScale).toBe(FONT_SCALE_MIN);
    expect(resolveTheme({ ...lightSettings(), fontScale: 1.2 }).fontScale).toBe(1.2);
  });

  it("applyThemeToRoot writes the clamped --font-scale, never a wild value", () => {
    const { root } = installFakeDom("/", false);
    applyThemeToRoot({ ...lightSettings(), fontScale: 2 });
    expect(root.style.values.get("--font-scale")).toBe("1.3");
    applyThemeToRoot({ ...lightSettings(), fontScale: 0.5 });
    expect(root.style.values.get("--font-scale")).toBe("0.85");
  });
});

describe("applyThemeToRoot persists the choice", () => {
  afterEach(() => {
    restoreDom();
  });

  it("toggling light -> dark writes the cache with the dark choice", async () => {
    const { root, storage } = installFakeDom("/", false);
    applyThemeToRoot(lightSettings());
    await new Promise((resolve) => setTimeout(resolve, 0));
    const lightCache = JSON.parse(storage.store.get(THEME_CACHE_KEY) ?? "null") as {
      theme?: unknown;
      mode?: unknown;
    } | null;
    expect(lightCache?.theme).toBe("light");
    expect(lightCache?.mode).toBe("light");
    expect(root.classList.contains("dark")).toBe(false);
    applyThemeToRoot(darkSettings());
    await new Promise((resolve) => setTimeout(resolve, 0));
    const darkCache = JSON.parse(storage.store.get(THEME_CACHE_KEY) ?? "null") as {
      theme?: unknown;
      mode?: unknown;
    } | null;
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

  it("mirrors the cache to localStorage even when IndexedDB is available", async () => {
    // Regression: the pre-paint bootstrap reads the cache from
    // localStorage only, but @/lib/storage writes to IndexedDB whenever
    // it exists — so in a real browser the cache was never where the
    // bootstrap looked, and dark users flashed light on every load.
    // With IndexedDB stubbed present, storage.setItem cannot touch
    // localStorage, so this cannot pass via its fallback path.
    const { root, storage, window: fakeWindow } = installFakeDom("/", false);
    const idb = makeFakeIndexedDb();
    (fakeWindow as Record<string, unknown>).indexedDB = idb;
    storage.setItem("knowly.theme.v1", JSON.stringify({ mode: "dark" }));

    applyThemeToRoot(darkSettings());

    // The mirror is synchronous: present before any async write settles.
    const cache = JSON.parse(storage.store.get(THEME_CACHE_KEY) ?? "null") as {
      theme?: unknown;
      mode?: unknown;
    } | null;
    expect(cache?.theme).toBe("dark");
    expect(cache?.mode).toBe("dark");
    expect(storage.store.has("knowly.theme.v1")).toBe(false);

    // The async IndexedDB write still happens for other readers.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const idbCache = JSON.parse(idb.puts.get(THEME_CACHE_KEY) ?? "null") as {
      theme?: unknown;
    } | null;
    expect(idbCache?.theme).toBe("dark");
    expect(idb.deletes).toContain("knowly.theme.v1");

    // Round trip: the bootstrap paints dark from the mirrored cache.
    root.classes.clear();
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("light")).toBe(false);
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

  it("resolveTheme keeps the explicit Reduced motion setting separate", () => {
    // Potato Mode forces the combined reducedMotion on, but the explicit
    // signal must still say whether the user chose it — the Potato
    // spinner exception keys off the explicit class.
    expect(resolveTheme({ ...potatoSettings(), reducedMotion: false }).explicitReducedMotion).toBe(
      false,
    );
    expect(resolveTheme({ ...potatoSettings(), reducedMotion: true }).explicitReducedMotion).toBe(
      true,
    );
    expect(resolveTheme({ ...lightSettings(), reducedMotion: true }).explicitReducedMotion).toBe(
      true,
    );
  });

  it("applyThemeToRoot paints reduce-motion-explicit only for the explicit setting", () => {
    const { root } = installFakeDom("/", false);
    applyThemeToRoot({ ...potatoSettings(), reducedMotion: false });
    expect(root.classList.contains("potato-mode")).toBe(true);
    expect(root.classList.contains("reduce-motion")).toBe(true);
    expect(root.classList.contains("reduce-motion-explicit")).toBe(false);
    applyThemeToRoot({ ...potatoSettings(), reducedMotion: true });
    expect(root.classList.contains("reduce-motion-explicit")).toBe(true);
    // Turning the explicit setting off while Potato stays on restores
    // the spinner exception without a reload.
    applyThemeToRoot({ ...potatoSettings(), reducedMotion: false });
    expect(root.classList.contains("reduce-motion-explicit")).toBe(false);
    expect(root.classList.contains("reduce-motion")).toBe(true);
  });

  it("bootstrap: potato-only cache does not paint reduce-motion-explicit", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({
        ...resolveTheme({ ...potatoSettings(), reducedMotion: false }),
        mode: "light",
        theme: "light",
      }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("potato-mode")).toBe(true);
    expect(root.classList.contains("reduce-motion")).toBe(true);
    expect(root.classList.contains("reduce-motion-explicit")).toBe(false);
  });

  it("bootstrap: explicit Reduced motion cache paints reduce-motion-explicit", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({
        ...resolveTheme({ ...potatoSettings(), reducedMotion: true }),
        mode: "light",
        theme: "light",
      }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("reduce-motion-explicit")).toBe(true);
  });

  it("bootstrap: old cache without the explicit field is treated as explicit", () => {
    const { root, storage } = installFakeDom("/", false);
    const cached = {
      ...resolveTheme({ ...potatoSettings(), reducedMotion: false }),
      mode: "light",
      theme: "light",
    } as Record<string, unknown>;
    delete cached.explicitReducedMotion;
    storage.setItem(THEME_CACHE_KEY, JSON.stringify(cached));
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    // Conservative until the first applyThemeToRoot rewrites the cache.
    expect(root.classList.contains("reduce-motion-explicit")).toBe(true);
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
    const { root, storage, themeColorMeta } = installFakeDom("/", false);
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({ ...resolveTheme(potatoSettings()), mode: "light", theme: "light" }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("potato-mode")).toBe(true);
    expect(root.classList.contains("reduce-motion")).toBe(true);
    expect(root.classList.contains("light")).toBe(true);
    expect(themeColorMeta.getAttribute("content")).toBe("#FCF9F3");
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

describe("Potato Mode: device-local storage", () => {
  afterEach(() => {
    clearDevicePotatoMode();
    restoreDom();
  });

  it("is unset (null) on a device that never chose, distinct from off", () => {
    installFakeDom("/", false);
    expect(getDevicePotatoMode()).toBeNull();
  });

  it("round-trips through its own localStorage key", () => {
    const { storage } = installFakeDom("/", false);
    setDevicePotatoMode(true);
    expect(storage.store.get(POTATO_MODE_KEY)).toBe("true");
    expect(getDevicePotatoMode()).toBe(true);
    setDevicePotatoMode(false);
    expect(storage.store.get(POTATO_MODE_KEY)).toBe("false");
    expect(getDevicePotatoMode()).toBe(false);
  });

  it("refresh re-reads a value written by another tab", () => {
    const { storage } = installFakeDom("/", false);
    setDevicePotatoMode(false);
    storage.setItem(POTATO_MODE_KEY, "true");
    expect(refreshDevicePotatoMode()).toBe(true);
    expect(getDevicePotatoMode()).toBe(true);
  });

  it("bootstrap paints Potato Mode from the device key even with no theme cache", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(POTATO_MODE_KEY, "true");
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("potato-mode")).toBe(true);
    expect(root.classList.contains("reduce-motion")).toBe(true);
    expect(root.classList.contains("light")).toBe(true);
  });

  it("bootstrap: device key off beats a stale theme cache with Potato Mode on", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(POTATO_MODE_KEY, "false");
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({
        ...resolveTheme({ ...DEFAULT_SETTINGS, potatoMode: true }),
        mode: "light",
        theme: "light",
      }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("potato-mode")).toBe(false);
  });

  it("bootstrap: device key on beats a theme cache without Potato Mode (account switch)", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(POTATO_MODE_KEY, "true");
    storage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({ ...resolveTheme(lightSettings()), mode: "light", theme: "light" }),
    );
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("potato-mode")).toBe(true);
    expect(root.classList.contains("reduce-motion")).toBe(true);
  });
});

describe("device-local theme choice: signed-out landing/login (PR #78)", () => {
  afterEach(() => {
    clearDeviceThemeMode();
    restoreDom();
  });

  it("round-trips through its own device key", () => {
    installFakeDom("/", false);
    expect(getDeviceThemeMode()).toBeNull();
    setDeviceThemeMode("dark");
    expect(getDeviceThemeMode()).toBe("dark");
    expect(localStorage.getItem(DEVICE_THEME_KEY)).toBe("dark");
  });

  it("a device dark choice applies over light account settings", () => {
    const { root } = installFakeDom("/", false);
    setDeviceThemeMode("dark");
    applyThemeToRoot(lightSettings());
    expect(root.classList.contains("dark")).toBe(true);
  });

  it("a device system choice follows the OS signed-out", () => {
    const { root } = installFakeDom("/login", true);
    setDeviceThemeMode("system");
    applyThemeToRoot(lightSettings());
    expect(root.classList.contains("dark")).toBe(true);
  });

  it("a device light choice applies over dark account settings", () => {
    const { root } = installFakeDom("/", true);
    setDeviceThemeMode("light");
    applyThemeToRoot(darkSettings());
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("shared views still ignore the device choice", () => {
    const { root } = installFakeDom("/share/abc", true);
    setDeviceThemeMode("dark");
    applyThemeToRoot(darkSettings());
    expect(root.classList.contains("light")).toBe(true);
  });

  it("bootstrap paints device dark before hydration, cache or not", () => {
    const { root, storage } = installFakeDom("/", false);
    storage.setItem(DEVICE_THEME_KEY, "dark");
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("dark")).toBe(true);
  });

  it("bootstrap resolves a device system choice against the OS", () => {
    const { root, storage } = installFakeDom("/login", true);
    storage.setItem(DEVICE_THEME_KEY, "system");
    (0, eval)(THEME_BOOTSTRAP_SCRIPT);
    expect(root.classList.contains("dark")).toBe(true);
  });

  it("refresh picks up a choice made in another tab (CodeRabbit, PR #78)", () => {
    const { storage } = installFakeDom("/", false);
    setDeviceThemeMode("light");
    expect(getDeviceThemeMode()).toBe("light");
    // Another tab chooses dark: it writes the shared key directly.
    // This tab's session cache still says light until the refresh the
    // store's storage listener performs.
    storage.setItem(DEVICE_THEME_KEY, "dark");
    expect(getDeviceThemeMode()).toBe("light");
    expect(refreshDeviceThemeMode()).toBe("dark");
    expect(getDeviceThemeMode()).toBe("dark");
    expect(effectiveThemeMode(lightSettings())).toBe("dark");
  });

  it("refresh picks up another tab clearing the choice (reset/wipe)", () => {
    const { storage } = installFakeDom("/", false);
    setDeviceThemeMode("dark");
    storage.removeItem(DEVICE_THEME_KEY);
    expect(refreshDeviceThemeMode()).toBeNull();
    expect(getDeviceThemeMode()).toBeNull();
    // With no device override the account value drives the display.
    expect(effectiveThemeMode(darkSettings())).toBe("dark");
    expect(effectiveThemeMode(lightSettings())).toBe("light");
  });
});
