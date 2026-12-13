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
} from "./privacy-preferences";
import { DECLINE_COOLDOWN_DAYS, isDeclineCooldownActive } from "./friendships";
import { isMissingDeleteAccountFunctionError } from "../account-deletion";

describe("privacy preferences", () => {
  it("defaults preserve previous behaviour (everything on)", () => {
    window.localStorage.removeItem(PRIVACY_PREFS_KEY);
    expect(getPrivacyPreferences()).toEqual(DEFAULT_PRIVACY_PREFERENCES);
  });

  it("round-trips saved opt-outs", () => {
    savePrivacyPreferences({ ...DEFAULT_PRIVACY_PREFERENCES, showPresence: false, joinLeagues: false });
    const prefs = getPrivacyPreferences();
    expect(prefs.showPresence).toBe(false);
    expect(prefs.joinLeagues).toBe(false);
    expect(prefs.sendTyping).toBe(true);
    window.localStorage.removeItem(PRIVACY_PREFS_KEY);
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
      isDeclineCooldownActive({ status: "pending", requester_id: "me", updated_at: now.toISOString() }, "me", now),
    ).toBe(false);
  });
});

describe("account deletion error mapping", () => {
  it("recognises a missing RPC", () => {
    expect(isMissingDeleteAccountFunctionError({ code: "PGRST202" })).toBe(true);
    expect(
      isMissingDeleteAccountFunctionError({ message: "Could not find the function public.delete_my_account" }),
    ).toBe(true);
  });

  it("does not misclassify real failures", () => {
    expect(isMissingDeleteAccountFunctionError({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isMissingDeleteAccountFunctionError({})).toBe(false);
  });
});
