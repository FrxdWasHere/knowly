import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Node test env: stub window/localStorage like chat-notifications.test.ts.
const localStore = new Map<string, string>();
beforeEach(() => {
  localStore.clear();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => localStore.get(key) ?? null,
      setItem: (key: string, value: string) => void localStore.set(key, value),
      removeItem: (key: string) => void localStore.delete(key),
    },
  });
});
afterEach(() => vi.unstubAllGlobals());
import {
  DEFAULT_PRIVACY_PREFERENCES,
  getPrivacyPreferences,
  PRIVACY_PREFS_KEY,
  savePrivacyPreferences,
  subscribePrivacyPreferences,
} from "./privacy-preferences";
import { DECLINE_COOLDOWN_DAYS, isDeclineCooldownActive } from "./friendships";
import { isMissingDeleteAccountFunctionError } from "../account-deletion";

describe("privacy preferences", () => {
  it("defaults preserve previous behaviour (everything on)", () => {
    window.localStorage.removeItem(PRIVACY_PREFS_KEY);
    expect(getPrivacyPreferences()).toEqual(DEFAULT_PRIVACY_PREFERENCES);
  });

  it("round-trips saved opt-outs", () => {
    savePrivacyPreferences({
      ...DEFAULT_PRIVACY_PREFERENCES,
      showPresence: false,
      joinLeagues: false,
    });
    const prefs = getPrivacyPreferences();
    expect(prefs.showPresence).toBe(false);
    expect(prefs.joinLeagues).toBe(false);
    expect(prefs.sendTyping).toBe(true);
    window.localStorage.removeItem(PRIVACY_PREFS_KEY);
  });

  it("reports a failed write instead of claiming success", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => null,
        setItem: () => {
          throw new Error("quota");
        },
        removeItem: () => {},
      },
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    expect(savePrivacyPreferences({ ...DEFAULT_PRIVACY_PREFERENCES, showPresence: false })).toBe(
      false,
    );
  });

  it("notifies subscribers on save and on cross-tab storage events", () => {
    const listeners = new Map<string, Set<(event: unknown) => void>>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => localStore.get(key) ?? null,
        setItem: (key: string, value: string) => void localStore.set(key, value),
        removeItem: (key: string) => void localStore.delete(key),
      },
      dispatchEvent: (event: { type: string }) => {
        for (const fn of listeners.get(event.type) ?? []) fn(event);
        return true;
      },
      addEventListener: (type: string, fn: (event: unknown) => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)?.add(fn);
      },
      removeEventListener: (type: string, fn: (event: unknown) => void) => {
        listeners.get(type)?.delete(fn);
      },
    });
    const seen: boolean[] = [];
    const unsubscribe = subscribePrivacyPreferences((prefs) => seen.push(prefs.showPresence));
    expect(savePrivacyPreferences({ ...DEFAULT_PRIVACY_PREFERENCES, showPresence: false })).toBe(
      true,
    );
    // Another tab writes directly, then the storage event arrives.
    localStore.set(
      PRIVACY_PREFS_KEY,
      JSON.stringify({ ...DEFAULT_PRIVACY_PREFERENCES, showPresence: true }),
    );
    for (const fn of listeners.get("storage") ?? []) fn({ key: PRIVACY_PREFS_KEY });
    expect(seen).toEqual([false, true]);
    unsubscribe();
    savePrivacyPreferences({ ...DEFAULT_PRIVACY_PREFERENCES, showPresence: false });
    expect(seen).toEqual([false, true]);
  });

  it("repairs a corrupt blob to defaults", () => {
    window.localStorage.setItem(PRIVACY_PREFS_KEY, "{not json");
    expect(getPrivacyPreferences()).toEqual(DEFAULT_PRIVACY_PREFERENCES);
    window.localStorage.setItem(PRIVACY_PREFS_KEY, JSON.stringify({ showPresence: "no" }));
    expect(getPrivacyPreferences().showPresence).toBe(true);
    window.localStorage.removeItem(PRIVACY_PREFS_KEY);
  });
});

describe("decline cooldown", () => {
  const now = new Date("2026-12-13T00:00:00Z");
  const declined = (daysAgo: number, requester = "me") => ({
    status: "declined",
    requester_id: requester,
    updated_at: new Date(now.getTime() - daysAgo * 86400000).toISOString(),
  });

  it("blocks re-asking soon after being declined", () => {
    expect(isDeclineCooldownActive(declined(1), "me", now)).toBe(true);
    expect(isDeclineCooldownActive(declined(DECLINE_COOLDOWN_DAYS - 1), "me", now)).toBe(true);
  });

  it("allows re-asking after the cooldown", () => {
    expect(isDeclineCooldownActive(declined(DECLINE_COOLDOWN_DAYS + 1), "me", now)).toBe(false);
  });

  it("allows asking when I was the one who declined", () => {
    expect(isDeclineCooldownActive(declined(1, "them"), "me", now)).toBe(false);
  });

  it("ignores non-declined and missing rows", () => {
    expect(isDeclineCooldownActive(null, "me", now)).toBe(false);
    expect(
      isDeclineCooldownActive(
        { status: "pending", requester_id: "me", updated_at: now.toISOString() },
        "me",
        now,
      ),
    ).toBe(false);
  });
});

describe("account deletion error mapping", () => {
  it("recognises a missing RPC", () => {
    expect(isMissingDeleteAccountFunctionError({ code: "PGRST202" })).toBe(true);
    expect(
      isMissingDeleteAccountFunctionError({
        message: "Could not find the function public.delete_my_account",
      }),
    ).toBe(true);
  });

  it("does not misclassify real failures", () => {
    expect(
      isMissingDeleteAccountFunctionError({ code: "42501", message: "permission denied" }),
    ).toBe(false);
    expect(isMissingDeleteAccountFunctionError({})).toBe(false);
  });
});
