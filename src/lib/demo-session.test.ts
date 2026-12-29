import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Demo signed-in mode (Knowly 5.2.4): the demo session IS the stored demo
 * dataset — no Supabase session, no network. These tests cover the session
 * lifecycle (stored → visible → exited) and the demo profile edit, against
 * a stubbed window.localStorage. The live DB is never touched: with no
 * Supabase env vars in the test env, `getCurrentUserId()` returns null,
 * so `isDemoSocialActive()` reflects the blob alone.
 */
import {
  DEMO_ASSET_URLS,
  DEMO_SESSION_CHANGED_EVENT,
  cacheDemoAssetsForOffline,
  clearDemoSocialOnRealAuthEvent,
  demoAssetCacheName,
  exitDemoSession,
  getDemoSessionProfile,
  isDemoNetworkGateActive,
  isDemoSessionStored,
  notifyDemoSessionChanged,
} from "./demo-session";
import {
  demoUpdateMyProfile,
  hasStoredAuthSession,
  getDemoSocial,
  isDemoSocialActive,
  loadDemoSocial,
  type DemoSocialData,
} from "./social/demo-social";

type LocalStorageMock = {
  values: Map<string, string>;
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  clear: () => void;
  key: (index: number) => string | null;
  readonly length: number;
};

function makeLocalStorageMock(): LocalStorageMock {
  const values = new Map<string, string>();
  return {
    values,
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    removeItem(key: string) {
      values.delete(key);
    },
    clear() {
      values.clear();
    },
    key(index: number) {
      return [...values.keys()][index] ?? null;
    },
    get length() {
      return values.size;
    },
  };
}

const storage = makeLocalStorageMock();
const dispatchEvent = vi.fn();

function seed(): DemoSocialData {
  return {
    version: 1,
    me: {
      id: "demo-alex",
      username: "alex_rivera",
      display_name: "Alex Rivera",
      avatar_emoji: "🧠",
      avatar_image: null,
      is_verified: false,
      total_xp: 1250,
      current_streak: 6,
      longest_streak: 12,
      grade_level: "Grade 10",
      school: "School of Our Lady of La Salette",
      created_at: "2026-11-01T00:00:00.000Z",
      updated_at: "2026-12-01T00:00:00.000Z",
    },
    profiles: [],
    friendships: [],
    threads: [],
    members: [],
    messages: [],
    bulletin: [],
    inviteCodes: { "demo-alex": "ALEX-1234" },
    // Feature 139: duels, leagues, rooms, feed, races — empty in this seed.
    duels: [],
    leagueEntries: [],
    rooms: [],
    roomMembers: [],
    feed: [],
    streakRaces: [],
  };
}

beforeEach(() => {
  storage.clear();
  dispatchEvent.mockClear();
  vi.stubGlobal("window", {
    localStorage: storage,
    dispatchEvent,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("demo session lifecycle", () => {
  it("is not stored with no demo dataset", () => {
    expect(isDemoSessionStored()).toBe(false);
    expect(getDemoSessionProfile()).toBeNull();
  });

  it("is stored once the demo dataset is loaded, and exposes Alex", () => {
    loadDemoSocial(seed());
    expect(isDemoSessionStored()).toBe(true);
    expect(getDemoSessionProfile()?.display_name).toBe("Alex Rivera");
    expect(getDemoSessionProfile()?.username).toBe("alex_rivera");
  });

  it("isDemoSocialActive is true with a stored dataset and nobody signed in", async () => {
    loadDemoSocial(seed());
    await expect(isDemoSocialActive()).resolves.toBe(true);
  });

  it("notifyDemoSessionChanged dispatches the demo-session event", () => {
    notifyDemoSessionChanged();
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    expect(dispatchEvent.mock.calls[0][0]).toBeInstanceOf(Event);
    expect((dispatchEvent.mock.calls[0][0] as Event).type).toBe(DEMO_SESSION_CHANGED_EVENT);
  });

  it("exitDemoSession removes the dataset and notifies listeners", async () => {
    loadDemoSocial(seed());
    expect(isDemoSessionStored()).toBe(true);
    exitDemoSession();
    expect(isDemoSessionStored()).toBe(false);
    expect(getDemoSessionProfile()).toBeNull();
    await expect(isDemoSocialActive()).resolves.toBe(false);
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    expect((dispatchEvent.mock.calls[0][0] as Event).type).toBe(DEMO_SESSION_CHANGED_EVENT);
  });

  it("exitDemoSession is a no-op (except the notification) with no dataset", () => {
    exitDemoSession();
    expect(isDemoSessionStored()).toBe(false);
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
  });
});

describe("demoUpdateMyProfile", () => {
  it("patches the demo user's profile and persists it", () => {
    loadDemoSocial(seed());
    const updated = demoUpdateMyProfile({
      display_name: "Alex R.",
      school: "La Salette",
      bio: "Cramming bio.",
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.data.display_name).toBe("Alex R.");
    expect(updated.data.school).toBe("La Salette");
    expect(updated.data.bio).toBe("Cramming bio.");
    // Seed data the edit never touches stays exactly as seeded.
    expect(updated.data.total_xp).toBe(1250);
    expect(updated.data.current_streak).toBe(6);
    expect(updated.data.username).toBe("alex_rivera");
    expect(getDemoSocial()?.me.display_name).toBe("Alex R.");
  });

  it("returns unavailable with no demo dataset loaded", () => {
    const result = demoUpdateMyProfile({ display_name: "Nobody" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("unavailable");
  });
});

describe("clearDemoSocialOnRealAuthEvent (item 96)", () => {
  it("clears the dataset on a real sign-in, so fake friends cannot resurface later", () => {
    loadDemoSocial(seed());
    expect(isDemoSessionStored()).toBe(true);
    clearDemoSocialOnRealAuthEvent("SIGNED_IN");
    expect(isDemoSessionStored()).toBe(false);
  });

  it("clears the dataset on a real sign-out, so a dataset stored mid-session cannot resurrect the demo", () => {
    loadDemoSocial(seed());
    clearDemoSocialOnRealAuthEvent("SIGNED_OUT");
    expect(isDemoSessionStored()).toBe(false);
  });

  it("leaves the dataset alone on other auth events", () => {
    loadDemoSocial(seed());
    for (const event of [
      "INITIAL_SESSION",
      "TOKEN_REFRESHED",
      "PASSWORD_RECOVERY",
      "USER_UPDATED",
    ]) {
      clearDemoSocialOnRealAuthEvent(event);
      expect(isDemoSessionStored()).toBe(true);
    }
  });

  it("is a no-op with no dataset stored", () => {
    expect(isDemoSessionStored()).toBe(false);
    clearDemoSocialOnRealAuthEvent("SIGNED_IN");
    clearDemoSocialOnRealAuthEvent("SIGNED_OUT");
    expect(isDemoSessionStored()).toBe(false);
  });
});

describe("demo network gate", () => {
  it("is active with a demo dataset and no stored session", () => {
    loadDemoSocial(seed());
    expect(hasStoredAuthSession()).toBe(false);
    expect(isDemoNetworkGateActive()).toBe(true);
  });

  it("a stored Supabase session disables the gate (real account wins)", () => {
    loadDemoSocial(seed());
    storage.setItem("sb-project-auth-token", '{"access_token":"x"}');
    expect(hasStoredAuthSession()).toBe(true);
    expect(isDemoNetworkGateActive()).toBe(false);
  });

  it("no demo dataset, no gate", () => {
    expect(isDemoNetworkGateActive()).toBe(false);
  });

  it("an incoming auth callback lifts the gate so the provider initialises", () => {
    loadDemoSocial(seed());
    vi.stubGlobal("window", {
      localStorage: storage,
      dispatchEvent,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      location: { pathname: "/auth/callback", search: "?code=abc", hash: "" },
    });
    expect(isDemoNetworkGateActive()).toBe(false);
    vi.stubGlobal("window", {
      localStorage: storage,
      dispatchEvent,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      location: { pathname: "/auth/reset-password", search: "", hash: "#type=recovery" },
    });
    expect(isDemoNetworkGateActive()).toBe(false);
    // Ordinary demo browsing stays gated / network-free.
    vi.stubGlobal("window", {
      localStorage: storage,
      dispatchEvent,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      location: { pathname: "/dashboard", search: "", hash: "" },
    });
    expect(isDemoNetworkGateActive()).toBe(true);
  });
});

describe("cacheDemoAssetsForOffline (#28)", () => {
  const okResponse = () => ({ ok: true }) as unknown as Response;

  function stubCaches(put: (url: string, response: Response) => Promise<void>) {
    const open = vi.fn(async (_name: string) => ({ put }));
    vi.stubGlobal("window", {
      localStorage: storage,
      dispatchEvent,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      caches: { open },
    });
    return open;
  }

  it("writes both demo JSON responses into the SW static cache from the page", async () => {
    const put = vi.fn(async (_url: string, _response: Response) => {});
    const open = stubCaches(put);
    const responses = [okResponse(), okResponse()];
    await expect(cacheDemoAssetsForOffline(responses)).resolves.toBe(true);
    // Same cache the service worker serves cache-first; "dev" here
    // because the version define is absent under vitest.
    expect(open).toHaveBeenCalledWith(demoAssetCacheName());
    expect(demoAssetCacheName()).toBe("knowly-static-dev");
    expect(put.mock.calls.map(([url]) => url)).toEqual([...DEMO_ASSET_URLS]);
    expect(put.mock.calls.map(([, response]) => response)).toEqual(responses);
  });

  it("is a best-effort no-op without Cache Storage", async () => {
    // beforeEach window stub has no `caches`.
    await expect(cacheDemoAssetsForOffline([okResponse(), okResponse()])).resolves.toBe(false);
  });

  it("reports failure but still attempts the other asset when one write rejects", async () => {
    const put = vi.fn(async (url: string) => {
      if (url === "/sample-profile.json") throw new Error("quota");
    });
    stubCaches(put);
    await expect(cacheDemoAssetsForOffline([okResponse(), okResponse()])).resolves.toBe(false);
    expect(put).toHaveBeenCalledTimes(2);
  });

  it("does not cache a non-ok or missing response", async () => {
    const put = vi.fn(async (_url: string, _response: Response) => {});
    stubCaches(put);
    const notOk = { ok: false } as unknown as Response;
    await expect(cacheDemoAssetsForOffline([notOk, undefined])).resolves.toBe(false);
    expect(put).not.toHaveBeenCalled();
  });
});
