/**
 * Potato Mode is device-local (Fred, 15 Dec 2026): it persists on this
 * device/browser regardless of account — surviving sign-out, account
 * switch and demo mode — is never synced with the account snapshot, and
 * another device never inherits it.
 *
 * The provider wiring (updateSettings intercept, setState guard) is thin
 * delegation to the helpers tested here; there is no React rendering
 * harness in this repo, so these tests cover the logic those paths run:
 * migration from this device's own blob, device-wins normalisation for
 * states arriving from elsewhere (cloud snapshot on account switch,
 * backup import, demo sample profile — all of which land through
 * normalizeState/importState), and serialisation exclusion.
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
  POTATO_MODE_KEY,
  clearDevicePotatoMode,
  getDevicePotatoMode,
  setDevicePotatoMode,
} from "@/lib/theme-dom";
import { getItem, setItem, removeItem } from "@/lib/storage";
import type { AppState } from "@/lib/types";

vi.mock("@/lib/storage", () => ({
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
}));

const mockedGetItem = vi.mocked(getItem);
void setItem;
void removeItem;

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

function stateWithPotato(potatoMode: boolean): AppState {
  return {
    ...DEFAULT_STATE,
    settings: { ...DEFAULT_STATE.settings, potatoMode },
  };
}

function blobWithPotato(potatoMode: boolean): string {
  return JSON.stringify({
    version: STATE_VERSION,
    settings: { ...DEFAULT_STATE.settings, potatoMode },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  fakeLocalStorage = makeFakeLocalStorage();
  (globalThis as Record<string, unknown>).window = {};
  (globalThis as Record<string, unknown>).localStorage = fakeLocalStorage;
  clearDevicePotatoMode();
});

afterEach(() => {
  clearDevicePotatoMode();
  delete (globalThis as Record<string, unknown>).window;
  delete (globalThis as Record<string, unknown>).localStorage;
});

describe("one-time migration from this device's own blob", () => {
  it("adopts potatoMode: true from a pre-change local blob into the device key", async () => {
    mockedGetItem.mockResolvedValue(blobWithPotato(true));
    const result = await loadPersistedState();
    expect(result.state.settings.potatoMode).toBe(true);
    expect(fakeLocalStorage.store.get(POTATO_MODE_KEY)).toBe("true");
    expect(getDevicePotatoMode()).toBe(true);
  });

  it("adopts potatoMode: false from a pre-change local blob (migration is sealed)", async () => {
    mockedGetItem.mockResolvedValue(blobWithPotato(false));
    const result = await loadPersistedState();
    expect(result.state.settings.potatoMode).toBe(false);
    expect(fakeLocalStorage.store.get(POTATO_MODE_KEY)).toBe("false");
  });

  it("seals the migration as off on a fresh device with no blob", async () => {
    mockedGetItem.mockResolvedValue(null);
    const result = await loadPersistedState();
    expect(result.state.settings.potatoMode).toBe(false);
    expect(fakeLocalStorage.store.get(POTATO_MODE_KEY)).toBe("false");
  });

  it("does not seal the migration when the blob fails to load, so recovery can still adopt", async () => {
    mockedGetItem.mockResolvedValue('{"decks": [broken');
    const result = await loadPersistedState();
    expect(result.loadFailed).toBe(true);
    expect(result.state.settings.potatoMode).toBe(false);
    expect(getDevicePotatoMode()).toBeNull();

    const recovered = recoverCorruptState(blobWithPotato(true));
    expect(recovered.ok).toBe(true);
    expect(recovered.state?.settings.potatoMode).toBe(true);
    expect(fakeLocalStorage.store.get(POTATO_MODE_KEY)).toBe("true");
  });

  it("after migration, a later blob value no longer changes the device value", async () => {
    mockedGetItem.mockResolvedValue(blobWithPotato(true));
    await loadPersistedState();
    // The blob is rewritten without potatoMode by the autosave; even a
    // blob that somehow carries false (another account's state landed
    // here) must not switch this device off.
    mockedGetItem.mockResolvedValue(blobWithPotato(false));
    const result = await loadPersistedState();
    expect(result.state.settings.potatoMode).toBe(true);
    expect(fakeLocalStorage.store.get(POTATO_MODE_KEY)).toBe("true");
  });
});

describe("device value wins over states arriving from elsewhere", () => {
  it("account switch: another account's snapshot (potato off) does not clear this device", () => {
    setDevicePotatoMode(true);
    const next = normalizeState(stateWithPotato(false));
    expect(next.settings.potatoMode).toBe(true);
  });

  it("another device does not inherit: an account snapshot with potato on stays off here", () => {
    setDevicePotatoMode(false);
    const next = normalizeState(stateWithPotato(true));
    expect(next.settings.potatoMode).toBe(false);
  });

  it("demo/sample import shape: device value stands whatever the sample carries", () => {
    setDevicePotatoMode(true);
    // The demo sample profile ships potatoMode: false; importing it (the
    // importState path) must not turn this device's Potato Mode off.
    expect(withDevicePotatoMode(stateWithPotato(false)).settings.potatoMode).toBe(true);
    setDevicePotatoMode(false);
    expect(withDevicePotatoMode(stateWithPotato(true)).settings.potatoMode).toBe(false);
  });

  it("fresh device, never set: an imported potatoMode: true is not adopted", () => {
    expect(getDevicePotatoMode()).toBeNull();
    expect(withDevicePotatoMode(stateWithPotato(true)).settings.potatoMode).toBe(false);
    // And the import must not seal the migration — this device's own blob
    // can still be adopted on load.
    expect(getDevicePotatoMode()).toBeNull();
  });

  it("sign-out shape: nothing in load/normalise cycles clears the device key", async () => {
    setDevicePotatoMode(true);
    // Sign-out itself touches no settings; the next signed-out/demo load
    // and any normalisation must leave the key exactly as it was.
    mockedGetItem.mockResolvedValue(blobWithPotato(false));
    const result = await loadPersistedState();
    expect(result.state.settings.potatoMode).toBe(true);
    expect(normalizeState(stateWithPotato(false)).settings.potatoMode).toBe(true);
    expect(fakeLocalStorage.store.get(POTATO_MODE_KEY)).toBe("true");
  });
});

describe("sync / serialisation exclusion", () => {
  it("withoutDeviceLocalSettings omits potatoMode entirely, without mutating the input", () => {
    const state = stateWithPotato(true);
    const stripped = withoutDeviceLocalSettings(state);
    expect("potatoMode" in stripped.settings).toBe(false);
    expect(JSON.stringify(stripped)).not.toContain("potatoMode");
    expect(state.settings.potatoMode).toBe(true);
    // Everything else survives.
    expect(stripped.settings.theme).toBe(state.settings.theme);
    expect(stripped.decks).toBe(state.decks);
  });

  it("the autosave snapshot carries no potatoMode (the blob is account data)", () => {
    const snapshot = buildAutosaveSnapshot(stateWithPotato(true));
    expect(JSON.stringify(snapshot)).not.toContain("potatoMode");
    expect(snapshot.settings.wallpaper).toBeNull();
    expect(snapshot.settings.avatarImage).toBeNull();
  });

  it("a stripped state round-trips through normalizeState to the device value", () => {
    setDevicePotatoMode(true);
    const stripped = withoutDeviceLocalSettings(stateWithPotato(true));
    expect(normalizeState(stripped).settings.potatoMode).toBe(true);
    setDevicePotatoMode(false);
    expect(normalizeState(stripped).settings.potatoMode).toBe(false);
  });
});
