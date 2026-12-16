/**
 * Device-local theme choice vs account theme (CodeRabbit, PR #78).
 *
 * `settings.theme` is the ACCOUNT value — it serialises into the blob,
 * backups and the cloud snapshot. The device choice lives in its own
 * key and only decides what this device displays
 * (`effectiveThemeMode`). The defects pinned here: first-load hydration
 * sealed the default "light" in as a device choice, blocking the
 * account fallback; hydration mirrored the device value into
 * `settings.theme`, so it dirtied the account snapshot, could trigger
 * a whole-account upload at startup, and wrote itself back over the
 * account theme; and an import could desync the display from the
 * device choice (killing the OS listener for "system").
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildAutosaveSnapshot,
  loadPersistedState,
  normalizeState,
  recoverCorruptState,
  withDevicePotatoMode,
  withoutDeviceLocalSettings,
} from "./knowly";
import { DEFAULT_STATE, STATE_VERSION } from "@/lib/defaults";
import {
  DEVICE_THEME_KEY,
  clearDevicePotatoMode,
  clearDeviceThemeMode,
  effectiveThemeMode,
  getDeviceThemeMode,
  hasDeviceThemeMigrationRun,
  markDeviceThemeMigrated,
  setDeviceThemeMode,
} from "@/lib/theme-dom";
import { getItem } from "@/lib/storage";
import type { AppState, ThemeMode } from "@/lib/types";

vi.mock("@/lib/storage", () => ({
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
}));

const mockedGetItem = vi.mocked(getItem);

function makeFakeLocalStorage() {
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

let fakeLocalStorage: ReturnType<typeof makeFakeLocalStorage>;

function stateWithTheme(theme: ThemeMode): AppState {
  return { ...DEFAULT_STATE, settings: { ...DEFAULT_STATE.settings, theme } };
}

function blobWithTheme(theme: ThemeMode): string {
  return JSON.stringify({
    version: STATE_VERSION,
    settings: { ...DEFAULT_STATE.settings, theme },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  fakeLocalStorage = makeFakeLocalStorage();
  (globalThis as Record<string, unknown>).window = {};
  (globalThis as Record<string, unknown>).localStorage = fakeLocalStorage;
  clearDevicePotatoMode();
  clearDeviceThemeMode();
});

afterEach(() => {
  clearDevicePotatoMode();
  clearDeviceThemeMode();
  delete (globalThis as Record<string, unknown>).window;
  delete (globalThis as Record<string, unknown>).localStorage;
});

describe("first load: no saved library, no device choice", () => {
  it("does not adopt the default light theme as a device choice", async () => {
    mockedGetItem.mockResolvedValue(null);
    const result = await loadPersistedState();
    expect(result.state.settings.theme).toBe("light");
    // Nobody chose anything on this device — the key stays unset so an
    // account theme downloaded after sign-in can drive the display.
    expect(getDeviceThemeMode()).toBeNull();
    expect(fakeLocalStorage.store.has(DEVICE_THEME_KEY)).toBe(false);
    // The adoption decision is still sealed: a later blob (the saved
    // account copy) must not be adopted as a device choice either.
    expect(hasDeviceThemeMigrationRun()).toBe(true);
  });

  it("a downloaded account theme then drives the display, and stays the account value", async () => {
    mockedGetItem.mockResolvedValue(null);
    await loadPersistedState();
    // Cloud download lands through normalizeState/importState.
    const imported = withDevicePotatoMode(normalizeState(stateWithTheme("dark")));
    expect(imported.settings.theme).toBe("dark");
    expect(effectiveThemeMode(imported.settings)).toBe("dark");
    expect(getDeviceThemeMode()).toBeNull();
    // Reloading the saved blob does not convert the account fallback
    // into a device choice.
    mockedGetItem.mockResolvedValue(blobWithTheme("dark"));
    const reloaded = await loadPersistedState();
    expect(getDeviceThemeMode()).toBeNull();
    expect(effectiveThemeMode(reloaded.state.settings)).toBe("dark");
    // And a later account change to light is followed, not blocked.
    mockedGetItem.mockResolvedValue(blobWithTheme("light"));
    const changed = await loadPersistedState();
    expect(effectiveThemeMode(changed.state.settings)).toBe("light");
  });
});

describe("one-time adoption from this device's own pre-device-key blob", () => {
  it("adopts a saved dark choice into the device key, exactly once", async () => {
    mockedGetItem.mockResolvedValue(blobWithTheme("dark"));
    const result = await loadPersistedState();
    expect(getDeviceThemeMode()).toBe("dark");
    expect(fakeLocalStorage.store.get(DEVICE_THEME_KEY)).toBe("dark");
    expect(result.state.settings.theme).toBe("dark");
    // The account value in the blob may later change (another device);
    // this device keeps displaying its own choice.
    mockedGetItem.mockResolvedValue(blobWithTheme("light"));
    const reloaded = await loadPersistedState();
    expect(reloaded.state.settings.theme).toBe("light");
    expect(effectiveThemeMode(reloaded.state.settings)).toBe("dark");
  });

  it("does not seal the migration when the blob fails to load, so recovery can still adopt", async () => {
    mockedGetItem.mockResolvedValue('{"decks": [broken');
    const result = await loadPersistedState();
    expect(result.loadFailed).toBe(true);
    expect(getDeviceThemeMode()).toBeNull();
    expect(hasDeviceThemeMigrationRun()).toBe(false);

    const recovered = recoverCorruptState(blobWithTheme("system"));
    expect(recovered.ok).toBe(true);
    expect(getDeviceThemeMode()).toBe("system");
  });

  it("does not adopt the normalized default when the stored blob has no theme", async () => {
    // CodeRabbit, PR #78: {"settings":{}} normalized to theme "light"
    // and that default was sealed in as an explicit device choice,
    // blocking a later dark account import.
    mockedGetItem.mockResolvedValue(JSON.stringify({ version: STATE_VERSION, settings: {} }));
    const result = await loadPersistedState();
    expect(result.state.settings.theme).toBe("light");
    expect(getDeviceThemeMode()).toBeNull();
    expect(fakeLocalStorage.store.has(DEVICE_THEME_KEY)).toBe(false);
    expect(hasDeviceThemeMigrationRun()).toBe(true);
    // A later dark account copy drives the display, unblocked.
    mockedGetItem.mockResolvedValue(blobWithTheme("dark"));
    const reloaded = await loadPersistedState();
    expect(getDeviceThemeMode()).toBeNull();
    expect(effectiveThemeMode(reloaded.state.settings)).toBe("dark");
  });

  it("does not adopt a garbage stored theme either", async () => {
    mockedGetItem.mockResolvedValue(
      JSON.stringify({ version: STATE_VERSION, settings: { theme: "midnight" } }),
    );
    await loadPersistedState();
    expect(getDeviceThemeMode()).toBeNull();
    expect(fakeLocalStorage.store.has(DEVICE_THEME_KEY)).toBe(false);
    expect(hasDeviceThemeMigrationRun()).toBe(true);
  });

  it("recovery from a quarantined blob with no theme creates no override", async () => {
    const recovered = recoverCorruptState(JSON.stringify({ version: STATE_VERSION, settings: {} }));
    expect(recovered.ok).toBe(true);
    expect(getDeviceThemeMode()).toBeNull();
    expect(fakeLocalStorage.store.has(DEVICE_THEME_KEY)).toBe(false);
    expect(hasDeviceThemeMigrationRun()).toBe(true);
  });

  it("a reset (clear + re-mark) is not undone by the next load", async () => {
    setDeviceThemeMode("dark");
    // resetSettings: clear the override, re-mark the migration, and
    // return the account value to the default.
    clearDeviceThemeMode();
    markDeviceThemeMigrated();
    mockedGetItem.mockResolvedValue(blobWithTheme("light"));
    const result = await loadPersistedState();
    expect(getDeviceThemeMode()).toBeNull();
    expect(effectiveThemeMode(result.state.settings)).toBe("light");
  });
});

describe("device choice never dirties or overwrites the account snapshot", () => {
  it("serialisation carries the account theme, not the device choice", () => {
    setDeviceThemeMode("dark");
    const state = stateWithTheme("light");
    // Hydration/replacement helpers must not mirror the device value in.
    expect(withDevicePotatoMode(state).settings.theme).toBe("light");
    expect(withoutDeviceLocalSettings(state).settings.theme).toBe("light");
    expect(buildAutosaveSnapshot(state).settings.theme).toBe("light");
    // Display still follows the device.
    expect(effectiveThemeMode(state.settings)).toBe("dark");
  });

  it("an import cannot desync a device system choice from the OS listener", () => {
    setDeviceThemeMode("system");
    // Cloud/backup import replaces the account value with light…
    const imported = withDevicePotatoMode(normalizeState(stateWithTheme("light")));
    expect(imported.settings.theme).toBe("light");
    // …but the effective theme stays system, so the store's OS
    // listener (keyed on effectiveThemeMode) stays subscribed.
    expect(effectiveThemeMode(imported.settings)).toBe("system");
    expect(getDeviceThemeMode()).toBe("system");
  });
});
