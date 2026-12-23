/**
 * Tests for the ChatPushSetup component (theme E).
 *
 * No jsdom / Testing Library in this repo (vitest runs in node), so the
 * component renders with react-dom/server's renderToStaticMarkup — it
 * takes no props and reads its initial state from sync browser checks,
 * so no effects need to run to render.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatPushSetup } from "./chat-push-setup";

function makeLocalStorageMock() {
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

beforeEach(() => {
  storage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ChatPushSetup", () => {
  it("says push is unsupported with no browser globals", () => {
    vi.stubGlobal("window", { localStorage: storage } as unknown as Window & typeof globalThis);
    const html = renderToStaticMarkup(<ChatPushSetup />);
    expect(html).toContain("Push notifications");
    expect(html).toContain("aren&#x27;t supported in this browser");
  });

  it("renders the toggle and the not-ready note when the browser supports push", () => {
    vi.stubGlobal("window", {
      localStorage: storage,
      Notification: { permission: "default" as NotificationPermission },
      navigator: { serviceWorker: {} },
      PushManager: class {},
    } as unknown as Window & typeof globalThis);
    const html = renderToStaticMarkup(<ChatPushSetup />);
    expect(html).toContain("Push notifications");
    expect(html).toContain("even when Knowly is closed");
    expect(html).toContain("Background push notifications are not enabled on this server yet");
  });
});
