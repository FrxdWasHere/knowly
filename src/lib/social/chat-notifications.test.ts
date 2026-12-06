/**
 * Tests for chat notifications (report item #82): the opt-in OS
 * notification gate, preference storage, and the Notification call itself.
 * The Notification API and `document`/`window` are stubbed — the test env
 * is node, so none of them exist there.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHAT_NOTIFICATION_PREFS_KEY,
  getChatNotificationPermission,
  getChatNotificationPreferences,
  isChatNotificationSupported,
  notifyChatMessage,
  requestChatNotificationPermission,
  saveChatNotificationPreferences,
  shouldShowChatNotification,
  showChatNotification,
  type ChatNotificationPreferences,
} from "./chat-notifications";

const localStore = new Map<string, string>();
const localStorageStub = {
  getItem: (key: string) => localStore.get(key) ?? null,
  setItem: (key: string, value: string) => {
    localStore.set(key, value);
  },
  removeItem: (key: string) => {
    localStore.delete(key);
  },
};

class MockNotification {
  static permission: NotificationPermission = "granted";
  static requestPermission = vi.fn(
    async (): Promise<NotificationPermission> => MockNotification.permission,
  );
  static instances: MockNotification[] = [];
  onclick: (() => void) | null = null;
  closed = false;

  constructor(
    public title: string,
    public options?: NotificationOptions,
  ) {
    MockNotification.instances.push(this);
  }

  close() {
    this.closed = true;
  }
}

const documentStub: { hidden: boolean } = { hidden: true };
const focusSpy = vi.fn();

function stubWindow(withNotification = true) {
  vi.stubGlobal("window", {
    localStorage: localStorageStub,
    focus: focusSpy,
    ...(withNotification ? { Notification: MockNotification } : {}),
  } as unknown as Window & typeof globalThis);
  vi.stubGlobal("document", documentStub as unknown as Document);
}

describe("chat notification preferences (item #82)", () => {
  beforeEach(() => {
    localStore.clear();
    MockNotification.instances = [];
    MockNotification.permission = "granted";
    MockNotification.requestPermission.mockClear();
    focusSpy.mockClear();
    documentStub.hidden = true;
    stubWindow();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to opt-in off, mentions-only on", () => {
    expect(getChatNotificationPreferences()).toEqual({
      enabled: false,
      mentionsOnly: true,
    });
  });

  it("round-trips saved preferences and repairs a bad blob to defaults", () => {
    const prefs: ChatNotificationPreferences = { enabled: true, mentionsOnly: false };
    saveChatNotificationPreferences(prefs);
    expect(localStore.get(CHAT_NOTIFICATION_PREFS_KEY)).toBe(JSON.stringify(prefs));
    expect(getChatNotificationPreferences()).toEqual(prefs);

    localStore.set(CHAT_NOTIFICATION_PREFS_KEY, "{not json");
    expect(getChatNotificationPreferences()).toEqual({ enabled: false, mentionsOnly: true });
  });

  it("reports support and permission from the browser", () => {
    expect(isChatNotificationSupported()).toBe(true);
    expect(getChatNotificationPermission()).toBe("granted");
    MockNotification.permission = "denied";
    expect(getChatNotificationPermission()).toBe("denied");
  });

  it("reports unsupported when the browser has no Notification API", () => {
    stubWindow(false);
    expect(isChatNotificationSupported()).toBe(false);
    expect(getChatNotificationPermission()).toBe("unsupported");
  });

  it("requests permission through the browser", async () => {
    MockNotification.permission = "default";
    await expect(requestChatNotificationPermission()).resolves.toBe("default");
    expect(MockNotification.requestPermission).toHaveBeenCalledOnce();
  });

  it("returns unsupported from the permission request when there is no API", async () => {
    stubWindow(false);
    await expect(requestChatNotificationPermission()).resolves.toBe("unsupported");
  });
});

describe("shouldShowChatNotification gate (item #82)", () => {
  const base = {
    prefs: { enabled: true, mentionsOnly: true },
    permission: "granted" as const,
    mentioned: true,
    documentHidden: true,
  };

  it("shows a mention when opted in, granted and backgrounded", () => {
    expect(shouldShowChatNotification(base)).toBe(true);
  });

  it("suppresses non-mentions in mentions-only mode", () => {
    expect(shouldShowChatNotification({ ...base, mentioned: false })).toBe(false);
    expect(
      shouldShowChatNotification({
        ...base,
        mentioned: false,
        prefs: { enabled: true, mentionsOnly: false },
      }),
    ).toBe(true);
  });

  it("never shows when opted out, ungranted, or in the foreground", () => {
    expect(
      shouldShowChatNotification({ ...base, prefs: { enabled: false, mentionsOnly: true } }),
    ).toBe(false);
    expect(shouldShowChatNotification({ ...base, permission: "denied" })).toBe(false);
    expect(shouldShowChatNotification({ ...base, permission: "default" })).toBe(false);
    expect(shouldShowChatNotification({ ...base, documentHidden: false })).toBe(false);
  });
});

describe("notifyChatMessage (item #82)", () => {
  beforeEach(() => {
    localStore.clear();
    MockNotification.instances = [];
    MockNotification.permission = "granted";
    focusSpy.mockClear();
    documentStub.hidden = true;
    stubWindow();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows an OS notification for a mention while backgrounded", () => {
    saveChatNotificationPreferences({ enabled: true, mentionsOnly: true });
    const onClick = vi.fn();
    const shown = notifyChatMessage({
      title: "Alex mentioned you",
      body: "hey, check this deck",
      threadId: "thread-1",
      mentioned: true,
      onClick,
    });
    expect(shown).toBe(true);
    expect(MockNotification.instances).toHaveLength(1);
    const note = MockNotification.instances[0];
    expect(note.title).toBe("Alex mentioned you");
    expect(note.options?.body).toBe("hey, check this deck");
    expect(note.options?.tag).toBe("knowly-chat:thread-1");

    // Clicking focuses the window, opens the thread, and closes the note.
    note.onclick?.();
    expect(focusSpy).toHaveBeenCalledOnce();
    expect(onClick).toHaveBeenCalledOnce();
    expect(note.closed).toBe(true);
  });

  it("shows nothing in the foreground — the in-app toast covers that case", () => {
    saveChatNotificationPreferences({ enabled: true, mentionsOnly: false });
    documentStub.hidden = false;
    const shown = notifyChatMessage({
      title: "Alex · Study group",
      body: "hello",
      threadId: "thread-1",
      mentioned: false,
    });
    expect(shown).toBe(false);
    expect(MockNotification.instances).toHaveLength(0);
  });

  it("shows nothing when opted out", () => {
    saveChatNotificationPreferences({ enabled: false, mentionsOnly: false });
    expect(
      notifyChatMessage({
        title: "Alex · Study group",
        body: "hello",
        threadId: "thread-1",
        mentioned: false,
      }),
    ).toBe(false);
  });

  it("showChatNotification returns false without the API", () => {
    stubWindow(false);
    expect(showChatNotification({ title: "x", body: "y", tag: "knowly-chat:t" })).toBe(false);
  });
});
