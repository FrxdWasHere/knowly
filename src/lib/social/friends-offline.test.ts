/**
 * Friends page offline regression — local builds.
 *
 * Diagnosis (Dec 2026, real modules, no mocks on the social layer): the
 * Friends page's `loadAll` treated ANY failure of `getMyProfile()` or
 * the four list calls as a hard page failure, so a signed-in user whose
 * backend is unreachable (the offline local-build case) got a
 * "Couldn't reach the server" panel and no Friends content at all —
 * after ~7s per query in postgrest's 1s+2s+4s retry backoff. The page
 * now degrades to an offline state for `network` / `unavailable`
 * errors instead (see `isOfflineSocialError` in friends-ui.ts).
 *
 * These tests pin the data-layer facts that fix relies on, against the
 * real Supabase client: an unreachable backend resolves to
 * `{ ok: false, error: "network" }` — it never throws — in every local
 * build shape, and the demo path loads fully offline. No live Supabase
 * is touched: the configured cases use a dummy URL and a fetch stub
 * that rejects, with fake timers flushing the retry backoffs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSampleSocial } from "../sample-social";

type StorageMock = {
  values: Map<string, string>;
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  clear: () => void;
  key: (index: number) => string | null;
  length: number;
};

function makeStorage(): StorageMock {
  const values = new Map<string, string>();
  const store: StorageMock = {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
    clear: () => values.clear(),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() {
      return values.size;
    },
  };
  return store;
}

const USER_ID = "user-local-1";

function fakeJwt(expSecondsFromNow: number): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + expSecondsFromNow;
  return `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: USER_ID, exp })}.${b64({})}`;
}

function sessionJson(expSecondsFromNow: number): string {
  return JSON.stringify({
    access_token: fakeJwt(expSecondsFromNow),
    refresh_token: "fake-refresh-token",
    expires_in: expSecondsFromNow,
    expires_at: Math.floor(Date.now() / 1000) + expSecondsFromNow,
    token_type: "bearer",
    user: { id: USER_ID, email: "fred@example.com" },
  });
}

async function loadSocialModules() {
  const socialClient = await import("./social-client");
  const profiles = await import("./profiles");
  const friendships = await import("./friendships");
  const demo = await import("./demo-social");
  return { ...socialClient, ...profiles, ...friendships, ...demo };
}

/** Run a promise to completion while flushing every retry backoff. */
async function flushRetries<T>(promise: Promise<T>): Promise<T> {
  const result = promise.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  await vi.advanceTimersByTimeAsync(120_000);
  const settled = await result;
  if (!settled.ok) throw settled.error;
  return settled.value;
}

describe("friends page offline — local builds", () => {
  let storage: StorageMock;

  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
    storage = makeStorage();
    vi.stubGlobal("window", {
      localStorage: storage,
      location: { hostname: "localhost" },
    });
    vi.stubGlobal("location", { hostname: "localhost" });
    vi.stubGlobal("localStorage", storage);
    // Offline: every network call fails fast.
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("fetch failed"))),
    );
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("unconfigured + no demo blob: every call returns unavailable, never throws", async () => {
    const m = await loadSocialModules();
    expect(m.isSocialConfigured()).toBe(false);
    expect(m.hasDemoSocial()).toBe(false);
    const results = await Promise.allSettled([
      m.getMyProfile(),
      m.listFriends(),
      m.listIncomingRequests(),
      m.listOutgoingRequests(),
      m.listBlocked(),
      m.getProfilesByIds(["user-x"]),
      m.ensureInviteCode(() => "ABCDEF"),
    ]);
    for (const result of results) {
      expect(result.status).toBe("fulfilled");
      if (result.status === "fulfilled") {
        expect(result.value.ok).toBe(false);
        if (!result.value.ok) expect(result.value.error).toBe("unavailable");
      }
    }
  });

  it("unconfigured + demo blob: the full load sequence succeeds offline", async () => {
    const m = await loadSocialModules();
    m.loadDemoSocial(buildSampleSocial(new Date("2026-12-01T00:00:00Z").getTime()));
    expect(m.hasDemoSocial()).toBe(true);
    const me = await m.getMyProfile();
    expect(me.ok).toBe(true);
    const [friends, incoming, outgoing, blocked] = await Promise.all([
      m.listFriends(),
      m.listIncomingRequests(),
      m.listOutgoingRequests(),
      m.listBlocked(),
    ]);
    expect(friends.ok).toBe(true);
    expect(incoming.ok).toBe(true);
    expect(outgoing.ok).toBe(true);
    expect(blocked.ok).toBe(true);
    if (friends.ok) expect(friends.data.length).toBe(11); // 11 accepted demo friends (5 original + 6 added Dec 2026)
    const ids = new Set<string>();
    for (const row of [
      ...(friends.ok ? friends.data : []),
      ...(incoming.ok ? incoming.data : []),
      ...(outgoing.ok ? outgoing.data : []),
      ...(blocked.ok ? blocked.data : []),
    ]) {
      ids.add(row.requester_id === m.getDemoMyId() ? row.addressee_id : row.requester_id);
    }
    const fetched = await m.getProfilesByIds([...ids]);
    expect(fetched.ok).toBe(true);
    const code = await m.ensureInviteCode(() => "ABCDEF");
    expect(code.ok).toBe(true);
  });

  it("configured + valid session + unreachable backend: network errors, never throws", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://dummy.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_dummy");
    const { supabase } = await import("@/integrations/supabase/client");
    const storageKey = (supabase.auth as unknown as { storageKey: string }).storageKey;
    storage.setItem(storageKey, sessionJson(3600));
    const m = await loadSocialModules();
    expect(m.isSocialConfigured()).toBe(true);
    // A signed-in user whose backend is unreachable: the page's first
    // call must resolve to a network error (the offline state), not
    // throw and strand the page on "Loading…" forever.
    const me = await flushRetries(m.getMyProfile());
    expect(me).toEqual({
      ok: false,
      error: "network",
      message: expect.stringContaining("fetch failed"),
    });
    const friends = await flushRetries(m.listFriends());
    expect(friends.ok).toBe(false);
    if (!friends.ok) expect(friends.error).toBe("network");
  });

  it("configured + expired session + unreachable backend: resolves signed-out, never throws", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://dummy.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_dummy");
    const { supabase } = await import("@/integrations/supabase/client");
    const storageKey = (supabase.auth as unknown as { storageKey: string }).storageKey;
    storage.setItem(storageKey, sessionJson(-3600));
    const m = await loadSocialModules();
    // The expired session's refresh retries against an unreachable
    // backend (real time: ~25s in auth-js) and then gives up: the id
    // comes back null, so the page reports signed-out. It must resolve,
    // never throw — the page then shows its sign-in panel.
    const userId = await flushRetries(m.getCurrentUserId());
    expect(userId).toBeNull();
    const me = await flushRetries(m.getMyProfile());
    expect(me.ok).toBe(false);
    if (!me.ok) expect(me.error).toBe("signed-out");
  });
});
