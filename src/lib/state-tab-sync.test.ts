import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STATE_STAMP_KEY, STATE_SYNC_CHANNEL } from "./state-tab-sync";

/**
 * In-process stand-in for BroadcastChannel (vitest runs in node, where
 * `window` is undefined). Delivery mirrors the real thing: async, to every
 * other instance on the same channel name, never back to the sender.
 */
class FakeBroadcastChannel {
  static buses = new Map<string, Set<FakeBroadcastChannel>>();
  readonly name: string;
  private handlers = new Set<(event: { data: unknown }) => void>();

  constructor(name: string) {
    this.name = name;
    let bus = FakeBroadcastChannel.buses.get(name);
    if (!bus) {
      bus = new Set();
      FakeBroadcastChannel.buses.set(name, bus);
    }
    bus.add(this);
  }

  addEventListener(_type: string, handler: (event: { data: unknown }) => void): void {
    this.handlers.add(handler);
  }

  removeEventListener(_type: string, handler: (event: { data: unknown }) => void): void {
    this.handlers.delete(handler);
  }

  postMessage(data: unknown): void {
    const bus = FakeBroadcastChannel.buses.get(this.name);
    if (!bus) return;
    for (const other of [...bus]) {
      if (other === this) continue;
      queueMicrotask(() => {
        for (const handler of other.handlers) handler({ data });
      });
    }
  }

  close(): void {
    FakeBroadcastChannel.buses.get(this.name)?.delete(this);
  }

  static reset(): void {
    FakeBroadcastChannel.buses.clear();
  }
}

function installFakeWindow(): void {
  (globalThis as Record<string, unknown>).window = {
    BroadcastChannel: FakeBroadcastChannel,
  };
}

function uninstallFakeWindow(): void {
  delete (globalThis as Record<string, unknown>).window;
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("state-tab-sync channel names (#20)", () => {
  it("uses the knowly-state channel and a stamp key beside the state blob", () => {
    expect(STATE_SYNC_CHANNEL).toBe("knowly-state");
    expect(STATE_STAMP_KEY).toBe("studyforge.state.v1.stamp");
  });
});

describe("nextStamp (#20)", () => {
  it("returns now when now is ahead of the last stamp", async () => {
    const { nextStamp } = await import("./state-tab-sync");
    expect(nextStamp(1000, 500)).toBe(1000);
  });

  it("increments when two saves land in the same millisecond", async () => {
    const { nextStamp } = await import("./state-tab-sync");
    expect(nextStamp(1000, 1000)).toBe(1001);
  });

  it("never goes backwards when the clock jumps back", async () => {
    const { nextStamp } = await import("./state-tab-sync");
    expect(nextStamp(500, 1000)).toBe(1001);
  });

  it("starts at the wall clock from no previous stamp", async () => {
    const { nextStamp } = await import("./state-tab-sync");
    expect(nextStamp(1000, 0)).toBe(1000);
  });
});

describe("isNewerStamp (#20)", () => {
  it("accepts a strictly greater stamp and rejects equal or older ones", async () => {
    const { isNewerStamp } = await import("./state-tab-sync");
    expect(isNewerStamp(101, 100)).toBe(true);
    expect(isNewerStamp(100, 100)).toBe(false);
    expect(isNewerStamp(99, 100)).toBe(false);
  });

  it("rejects non-finite stamps", async () => {
    const { isNewerStamp } = await import("./state-tab-sync");
    expect(isNewerStamp(Number.NaN, 100)).toBe(false);
    expect(isNewerStamp(Number.POSITIVE_INFINITY, 100)).toBe(false);
  });
});

describe("parseStamp (#20)", () => {
  it("reads a stored stamp and falls back to 0 for anything else", async () => {
    const { parseStamp } = await import("./state-tab-sync");
    expect(parseStamp("42")).toBe(42);
    expect(parseStamp("0")).toBe(0);
    expect(parseStamp(null)).toBe(0);
    expect(parseStamp("abc")).toBe(0);
    expect(parseStamp("-3")).toBe(0);
    expect(parseStamp("1.5")).toBe(0);
    expect(parseStamp("")).toBe(0);
  });
});

describe("state-tab-sync delivery between two tabs (#20)", () => {
  beforeEach(() => {
    vi.resetModules();
    FakeBroadcastChannel.reset();
    installFakeWindow();
  });

  afterEach(() => {
    FakeBroadcastChannel.reset();
    uninstallFakeWindow();
  });

  async function twoTabs() {
    const tabA = await import("./state-tab-sync");
    vi.resetModules();
    const tabB = await import("./state-tab-sync");
    return { tabA, tabB };
  }

  it("delivers a save from one tab to the other, but not back to the sender", async () => {
    const { tabA, tabB } = await twoTabs();
    const seenByA: unknown[] = [];
    const seenByB: unknown[] = [];
    tabA.subscribeToStateSync((message) => seenByA.push(message));
    tabB.subscribeToStateSync((message) => seenByB.push(message));
    tabA.initStateTabSync();
    tabB.initStateTabSync();
    await flush();

    tabA.broadcastStateSaved(123);
    await flush();

    expect(seenByA).toEqual([]);
    expect(seenByB).toHaveLength(1);
    expect(seenByB[0]).toMatchObject({ type: "state-saved", stamp: 123 });
  });

  it("ignores pings and malformed messages", async () => {
    const { tabA, tabB } = await twoTabs();
    const seenByB: unknown[] = [];
    tabB.subscribeToStateSync((message) => seenByB.push(message));
    tabA.initStateTabSync();
    tabB.initStateTabSync();
    await flush();
    expect(seenByB).toEqual([]);

    // Post straight onto the bus, bypassing the module's own senders.
    const raw = new FakeBroadcastChannel(STATE_SYNC_CHANNEL);
    raw.postMessage({ type: "state-saved", tabId: "someone-else", stamp: "not-a-number" });
    raw.postMessage({ type: "state-saved", tabId: "someone-else" });
    raw.postMessage({ type: "bogus", tabId: "someone-else", stamp: 1 });
    raw.postMessage(null);
    raw.postMessage("just a string");
    await flush();

    expect(seenByB).toEqual([]);
    raw.close();
  });

  it("stops delivering after close", async () => {
    const { tabA, tabB } = await twoTabs();
    const seenByB: unknown[] = [];
    tabB.subscribeToStateSync((message) => seenByB.push(message));
    tabA.initStateTabSync();
    tabB.initStateTabSync();
    await flush();

    tabB.closeStateTabSync();
    tabA.broadcastStateSaved(999);
    await flush();

    expect(seenByB).toEqual([]);
  });

  it("unsubscribing stops delivery to that listener only", async () => {
    const { tabA, tabB } = await twoTabs();
    const seenByB: unknown[] = [];
    const kept: unknown[] = [];
    const unsubscribe = tabB.subscribeToStateSync((message) => seenByB.push(message));
    tabB.subscribeToStateSync((message) => kept.push(message));
    tabA.initStateTabSync();
    tabB.initStateTabSync();
    await flush();

    unsubscribe();
    tabA.broadcastStateSaved(7);
    await flush();

    expect(seenByB).toEqual([]);
    expect(kept).toHaveLength(1);
  });
});

describe("state-tab-sync without BroadcastChannel support (#20)", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("no-ops instead of throwing when window is undefined", async () => {
    const mod = await import("./state-tab-sync");
    expect(() => mod.initStateTabSync()).not.toThrow();
    expect(() => mod.broadcastStateSaved(1)).not.toThrow();
    expect(() => mod.closeStateTabSync()).not.toThrow();
    const unsubscribe = mod.subscribeToStateSync(() => {
      throw new Error("must not be called");
    });
    expect(() => unsubscribe()).not.toThrow();
  });

  it("no-ops when window exists but has no BroadcastChannel", async () => {
    (globalThis as Record<string, unknown>).window = {};
    try {
      const mod = await import("./state-tab-sync");
      expect(() => mod.initStateTabSync()).not.toThrow();
      expect(() => mod.broadcastStateSaved(1)).not.toThrow();
      expect(() => mod.closeStateTabSync()).not.toThrow();
    } finally {
      delete (globalThis as Record<string, unknown>).window;
    }
  });
});
