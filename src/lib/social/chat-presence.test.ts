/**
 * Tests for chat-presence.ts: the pure presence/typing helpers and the
 * Realtime channel wiring (mocked client, like chat.test.ts).
 * No live DB, no network.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: null as any,
  demo: false,
}));

vi.mock("./social-client", () => ({
  getSocialClient: () => mocks.client,
}));

vi.mock("./demo-social", () => ({
  hasDemoSocial: () => mocks.demo,
  isDemoSocialActive: () => Promise.resolve(mocks.demo),
  getDemoMyId: () => "user-a",
}));

import {
  formatLastSeen,
  formatTypingLabel,
  isUserOnline,
  onlineUserIds,
  parsePresenceState,
  presenceChannelName,
  pruneTypingStates,
  shouldSendTypingUpdate,
  sortMembersByPresence,
  subscribeToChatPresence,
  subscribeToGlobalChatPresence,
  GLOBAL_PRESENCE_CHANNEL,
  TYPING_IDLE_MS,
  typingUsersFromPresence,
} from "./chat-presence";

function fakeChannel() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handlers: { event: string; filter: any; handler: (payload: any) => void }[] = [];
  let subscribeCb: ((status: string) => void) | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const channel: any = {
    handlers,
    presenceState: vi.fn(() => ({})),
    track: vi.fn(() => Promise.resolve("ok")),
    send: vi.fn(() => Promise.resolve("ok")),
    on: vi.fn((event: string, filter: unknown, handler: (payload: unknown) => void) => {
      handlers.push({ event, filter, handler });
      return channel;
    }),
    subscribe: vi.fn((cb?: (status: string) => void) => {
      subscribeCb = cb ?? null;
      return channel;
    }),
    fireSubscribe: (status: string) => subscribeCb?.(status),
    fire: (event: string, filterEvent: string, payload?: unknown) => {
      for (const h of handlers) {
        if (h.event !== event) continue;
        const fe = (h.filter as { event?: string })?.event;
        if (fe !== filterEvent) continue;
        h.handler(payload ?? {});
      }
    },
  };
  return channel;
}

beforeEach(() => {
  mocks.demo = false;
  mocks.client = { channel: vi.fn(() => fakeChannel()), removeChannel: vi.fn() };
});

describe("presenceChannelName", () => {
  it("names one channel per thread", () => {
    expect(presenceChannelName("thread-1")).toBe("chat-presence:thread-1");
  });
});

describe("parsePresenceState", () => {
  it("flattens per-key arrays into a map keyed by user id", () => {
    const state = parsePresenceState({
      "user-a": [{ user_id: "user-a", display_name: "Alex", typing: false }],
      "user-b": [
        { user_id: "user-b", display_name: "Bo", typing: true },
        { user_id: "user-b", display_name: "Bo (tab 2)", typing: false },
      ],
    });
    expect(Object.keys(state).sort()).toEqual(["user-a", "user-b"]);
    expect(state["user-b"].display_name).toBe("Bo (tab 2)");
    expect(state["user-b"].typing).toBe(false);
  });

  it("drops entries without a user id and survives malformed input", () => {
    expect(parsePresenceState({ k: [{ display_name: "No id" }, null, "junk"] })).toEqual({});
    expect(parsePresenceState(null)).toEqual({});
    expect(parsePresenceState("nope")).toEqual({});
    expect(parsePresenceState(undefined)).toEqual({});
  });
});

describe("onlineUserIds / isUserOnline", () => {
  const state = parsePresenceState({
    "user-a": [{ user_id: "user-a" }],
    "user-b": [{ user_id: "user-b" }],
  });
  it("lists tracked users and answers membership", () => {
    expect(onlineUserIds(state).sort()).toEqual(["user-a", "user-b"]);
    expect(isUserOnline(state, "user-a")).toBe(true);
    expect(isUserOnline(state, "user-c")).toBe(false);
  });
});

describe("typingUsersFromPresence", () => {
  it("returns typing others only, sorted, with a name fallback", () => {
    const state = parsePresenceState({
      "user-a": [{ user_id: "user-a", typing: true }],
      "user-c": [{ user_id: "user-c", display_name: "Cid", typing: true }],
      "user-b": [{ user_id: "user-b", typing: true }],
      "user-d": [{ user_id: "user-d", display_name: "Dee", typing: false }],
    });
    expect(typingUsersFromPresence(state, "user-a")).toEqual([
      { user_id: "user-b", display_name: "Someone" },
      { user_id: "user-c", display_name: "Cid" },
    ]);
  });
});

describe("formatTypingLabel", () => {
  it("renders nothing, one, two and many typists", () => {
    expect(formatTypingLabel([])).toBeNull();
    expect(formatTypingLabel(["Alex"])).toBe("Alex is typing…");
    expect(formatTypingLabel(["Alex", "Bo"])).toBe("Alex and Bo are typing…");
    expect(formatTypingLabel(["Alex", "Bo", "Cid"])).toBe("Alex, Bo and 1 other are typing…");
    expect(formatTypingLabel(["Alex", "Bo", "Cid", "Dee"])).toBe(
      "Alex, Bo and 2 others are typing…",
    );
  });
});

describe("sortMembersByPresence", () => {
  it("puts online members first, keeping order inside each group", () => {
    expect(sortMembersByPresence(["u1", "u2", "u3", "u4"], new Set(["u3", "u1"]))).toEqual([
      "u1",
      "u3",
      "u2",
      "u4",
    ]);
    expect(sortMembersByPresence(["u1", "u2"], [])).toEqual(["u1", "u2"]);
  });
});

describe("shouldSendTypingUpdate", () => {
  it("sends the first typing broadcast, throttles repeats, always sends transitions", () => {
    expect(shouldSendTypingUpdate(true, null, 1000)).toBe(true);
    expect(shouldSendTypingUpdate(false, null, 1000)).toBe(false);
    expect(shouldSendTypingUpdate(true, { at: 1000, typing: true }, 1500)).toBe(false);
    expect(shouldSendTypingUpdate(true, { at: 1000, typing: true }, 3000)).toBe(true);
    expect(shouldSendTypingUpdate(false, { at: 3000, typing: true }, 3100)).toBe(true);
    expect(shouldSendTypingUpdate(false, { at: 3100, typing: false }, 3200)).toBe(false);
  });
});

describe("pruneTypingStates", () => {
  it("expires entries older than TYPING_IDLE_MS and keeps fresh ones", () => {
    const typing = new Map([
      ["u1", { user_id: "u1", display_name: "A", at: 1000 }],
      ["u2", { user_id: "u2", display_name: "B", at: 9000 }],
    ]);
    const pruned = pruneTypingStates(typing, 1000 + TYPING_IDLE_MS + 1);
    expect([...pruned.keys()]).toEqual(["u2"]);
    expect(typing.size).toBe(2); // input untouched
  });
});

describe("formatLastSeen", () => {
  // Build relative to local noon so calendar-day assertions hold in every timezone.
  const now = new Date(2026, 11, 8, 12, 0, 0);
  const offsetIso = (ms: number) => new Date(now.getTime() - ms).toISOString();
  it("labels recent, hourly, yesterday and older sightings", () => {
    expect(formatLastSeen(null, now)).toBeNull();
    expect(formatLastSeen(offsetIso(30_000), now)).toBe("last seen just now");
    expect(formatLastSeen(offsetIso(5 * 60_000), now)).toBe("last seen 5m ago");
    expect(formatLastSeen(offsetIso(2 * 3_600_000), now)).toBe("last seen 2h ago");
    expect(formatLastSeen(new Date(2026, 11, 7, 18, 0, 0).toISOString(), now)).toBe(
      "last seen yesterday",
    );
    expect(formatLastSeen(new Date(2026, 11, 3, 9, 0, 0).toISOString(), now)).toBe(
      "last seen Dec 3",
    );
    expect(formatLastSeen("not-a-date", now)).toBeNull();
  });
});

describe("subscribeToChatPresence", () => {
  it("opens chat-presence:<threadId> and tracks on SUBSCRIBED", () => {
    const channel = fakeChannel();
    mocks.client.channel = vi.fn(() => channel);
    const sub = subscribeToChatPresence("thread-1", "user-a", "Alex", {});
    expect(mocks.client.channel).toHaveBeenCalledWith("chat-presence:thread-1");
    channel.fireSubscribe("SUBSCRIBED");
    expect(channel.track).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: "user-a", display_name: "Alex", typing: false }),
    );
    sub.unsubscribe();
    expect(mocks.client.removeChannel).toHaveBeenCalledWith(channel);
  });

  it("delivers presence syncs as a parsed map", () => {
    const channel = fakeChannel();
    mocks.client.channel = vi.fn(() => channel);
    channel.presenceState.mockReturnValue({
      "user-b": [{ user_id: "user-b", display_name: "Bo", typing: false }],
    });
    const seen: unknown[] = [];
    const sub = subscribeToChatPresence("thread-1", "user-a", "Alex", {
      onPresenceSync: (state) => seen.push(state),
    });
    channel.fire("presence", "sync");
    expect(seen).toHaveLength(1);
    expect(seen[0] as Record<string, { user_id: string }>).toEqual({
      "user-b": { user_id: "user-b", display_name: "Bo", typing: false },
    });
    sub.unsubscribe();
  });

  it("delivers typing broadcasts and drops them on a stop event", () => {
    const channel = fakeChannel();
    mocks.client.channel = vi.fn(() => channel);
    const seen: unknown[] = [];
    const sub = subscribeToChatPresence("thread-1", "user-a", "Alex", {
      onTypingChange: (typing) => seen.push(typing),
    });
    channel.fire("broadcast", "typing", {
      payload: { user_id: "user-b", display_name: "Bo", typing: true },
    });
    channel.fire("broadcast", "typing", {
      payload: { user_id: "user-b", display_name: "Bo", typing: false },
    });
    // My own broadcast is ignored.
    channel.fire("broadcast", "typing", {
      payload: { user_id: "user-a", display_name: "Alex", typing: true },
    });
    expect(seen).toEqual([[{ user_id: "user-b", display_name: "Bo" }], []]);
    sub.unsubscribe();
  });

  it("debounces setTyping: transition sends, steady repeats are throttled", () => {
    const channel = fakeChannel();
    mocks.client.channel = vi.fn(() => channel);
    const sub = subscribeToChatPresence("thread-1", "user-a", "Alex", {});
    sub.setTyping(true);
    sub.setTyping(true); // within the interval: suppressed
    sub.setTyping(false); // transition: sent
    sub.setTyping(false); // idle repeat: suppressed
    expect(channel.send).toHaveBeenCalledTimes(2);
    expect(channel.send).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        type: "broadcast",
        event: "typing",
        payload: expect.objectContaining({ user_id: "user-a", typing: true }),
      }),
    );
    expect(channel.send).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        payload: expect.objectContaining({ typing: false }),
      }),
    );
    sub.unsubscribe();
  });

  it("reports channel errors as presence-unavailable instead of crashing", () => {
    const channel = fakeChannel();
    mocks.client.channel = vi.fn(() => channel);
    let unavailable = 0;
    const sub = subscribeToChatPresence("thread-1", "user-a", "Alex", {
      onPresenceUnavailable: () => {
        unavailable += 1;
      },
    });
    channel.fireSubscribe("CHANNEL_ERROR");
    expect(unavailable).toBe(1);
    sub.unsubscribe();
  });

  it("is a no-op in demo mode and without a client", () => {
    mocks.demo = true;
    const channelSpy = vi.fn(() => fakeChannel());
    mocks.client.channel = channelSpy;
    const demoSub = subscribeToChatPresence("thread-1", "user-a", "Alex", {});
    demoSub.setTyping(true);
    demoSub.unsubscribe();
    expect(channelSpy).not.toHaveBeenCalled();

    mocks.demo = false;
    mocks.client = null;
    const offlineSub = subscribeToChatPresence("thread-1", "user-a", "Alex", {});
    offlineSub.setTyping(true);
    offlineSub.unsubscribe();
  });
});

describe("subscribeToGlobalChatPresence", () => {
  it("opens the global channel and tracks on SUBSCRIBED", () => {
    const channel = fakeChannel();
    mocks.client.channel = vi.fn(() => channel);
    const unsubscribe = subscribeToGlobalChatPresence("user-a", "Alex", {});
    expect(mocks.client.channel).toHaveBeenCalledWith(GLOBAL_PRESENCE_CHANNEL);
    expect(GLOBAL_PRESENCE_CHANNEL).toBe("chat-presence:global");
    channel.fireSubscribe("SUBSCRIBED");
    expect(channel.track).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: "user-a", display_name: "Alex" }),
    );
    unsubscribe();
    expect(mocks.client.removeChannel).toHaveBeenCalledWith(channel);
  });

  it("delivers presence syncs and registers no typing broadcast", () => {
    const channel = fakeChannel();
    mocks.client.channel = vi.fn(() => channel);
    channel.presenceState.mockReturnValue({
      "user-b": [{ user_id: "user-b", display_name: "Bo" }],
    });
    const seen: unknown[] = [];
    const unsubscribe = subscribeToGlobalChatPresence("user-a", "Alex", {
      onPresenceSync: (state) => seen.push(state),
    });
    channel.fire("presence", "sync");
    expect(seen).toHaveLength(1);
    expect(Object.keys(seen[0] as Record<string, unknown>)).toEqual(["user-b"]);
    expect(channel.handlers.some((h: { event: string }) => h.event === "broadcast")).toBe(false);
    unsubscribe();
  });

  it("is a no-op in demo mode and without a client, and reports channel errors", () => {
    mocks.demo = true;
    const channelSpy = vi.fn(() => fakeChannel());
    mocks.client.channel = channelSpy;
    subscribeToGlobalChatPresence("user-a", "Alex", {})();
    expect(channelSpy).not.toHaveBeenCalled();

    mocks.demo = false;
    mocks.client = null;
    subscribeToGlobalChatPresence("user-a", "Alex", {})();

    const channel = fakeChannel();
    mocks.client = { channel: vi.fn(() => channel), removeChannel: vi.fn() };
    let unavailable = 0;
    const unsubscribe = subscribeToGlobalChatPresence("user-a", "Alex", {
      onPresenceUnavailable: () => {
        unavailable += 1;
      },
    });
    channel.fireSubscribe("TIMED_OUT");
    expect(unavailable).toBe(1);
    unsubscribe();
  });
});
