import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Broker-session probe lifecycle (CodeRabbit PR #127 re-review).
 *
 * In a framed preview the real session can live in the editor
 * broker with no local `sb-*-auth-token` key, and seeding that key
 * into localStorage can fail. The resolved broker session is
 * therefore tracked separately from the local token: it lifts the
 * demo network gate even when nothing was written locally, and it
 * is forgotten when the session ends so demo re-entry re-asks the
 * broker instead of trusting a cached positive.
 */

const broker = vi.hoisted(() => ({
  getItem: vi.fn<(key: string) => Promise<string | null>>(),
}));

vi.mock("@/integrations/supabase/previewAuthStorage", () => ({
  brokeredPreviewStorage: () => ({
    getItem: broker.getItem,
    setItem: () => {},
    removeItem: () => {},
  }),
}));

function makeLocalStorageMock() {
  const values = new Map<string, string>();
  return {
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
}

let localStorageMock: ReturnType<typeof makeLocalStorageMock>;

async function loadDemoSocial() {
  vi.resetModules();
  return import("./demo-social");
}

beforeEach(() => {
  broker.getItem.mockReset();
  localStorageMock = makeLocalStorageMock();
  vi.stubEnv("VITE_SUPABASE_URL", "https://projectref.supabase.co");
  vi.stubGlobal("window", {
    localStorage: localStorageMock,
    location: { pathname: "/dashboard", search: "", hash: "" },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("broker session probe", () => {
  it("tracks a resolved broker session even when no local token was seeded", async () => {
    // Broker holds the session; localStorage seeding failed, so the
    // local scan sees nothing.
    broker.getItem.mockResolvedValue('{"access_token":"broker"}');
    const demo = await loadDemoSocial();
    expect(demo.hasStoredAuthSession()).toBe(false);
    await expect(demo.hasConfiguredAuthSession()).resolves.toBe(true);
    expect(broker.getItem).toHaveBeenCalledWith("sb-projectref-auth-token");
    // Resolved separately from the (absent) local token — this is
    // what lifts the demo gate in the auth provider.
    expect(demo.hasResolvedBrokerSession()).toBe(true);
    expect(demo.hasStoredAuthSession()).toBe(false);
    // Cached: guards do not re-ask the broker.
    await expect(demo.hasConfiguredAuthSession()).resolves.toBe(true);
    expect(broker.getItem).toHaveBeenCalledTimes(1);
  });

  it("invalidation after sign-out lets demo re-entry re-ask the broker", async () => {
    broker.getItem.mockResolvedValue('{"access_token":"broker"}');
    const demo = await loadDemoSocial();
    await expect(demo.hasConfiguredAuthSession()).resolves.toBe(true);
    expect(demo.hasResolvedBrokerSession()).toBe(true);

    // Session ends; the broker now holds a logout tombstone.
    demo.invalidateConfiguredAuthSessionProbe();
    expect(demo.hasResolvedBrokerSession()).toBe(false);
    broker.getItem.mockResolvedValue(null);
    await expect(demo.hasConfiguredAuthSession()).resolves.toBe(false);
    expect(broker.getItem).toHaveBeenCalledTimes(2);
    expect(demo.hasResolvedBrokerSession()).toBe(false);
  });

  it("caches a negative probe until invalidation", async () => {
    broker.getItem.mockResolvedValue(null);
    const demo = await loadDemoSocial();
    await expect(demo.hasConfiguredAuthSession()).resolves.toBe(false);
    await expect(demo.hasConfiguredAuthSession()).resolves.toBe(false);
    expect(broker.getItem).toHaveBeenCalledTimes(1);
    expect(demo.hasResolvedBrokerSession()).toBe(false);

    demo.invalidateConfiguredAuthSessionProbe();
    broker.getItem.mockResolvedValue('{"access_token":"broker"}');
    await expect(demo.hasConfiguredAuthSession()).resolves.toBe(true);
    expect(demo.hasResolvedBrokerSession()).toBe(true);
  });

  it("a probe in flight at invalidation cannot resurrect the resolved flag", async () => {
    let resolveProbe: (value: string | null) => void = () => {};
    broker.getItem.mockImplementation(
      () =>
        new Promise<string | null>((resolve) => {
          resolveProbe = resolve;
        }),
    );
    const demo = await loadDemoSocial();
    const pending = demo.hasConfiguredAuthSession();
    // Session ends while the broker reply is still outstanding.
    demo.invalidateConfiguredAuthSessionProbe();
    resolveProbe('{"access_token":"stale"}');
    await expect(pending).resolves.toBe(true);
    expect(demo.hasResolvedBrokerSession()).toBe(false);
    // The next check re-asks rather than trusting the stale reply.
    broker.getItem.mockResolvedValue(null);
    await expect(demo.hasConfiguredAuthSession()).resolves.toBe(false);
    expect(broker.getItem).toHaveBeenCalledTimes(2);
  });
});
