/**
 * Pop-out window helpers (`src/lib/popout.ts`).
 *
 * The popup flag is read from the RAW query string (not TanStack
 * Router's parsed search — `validateSearch` drops unknown keys), and
 * pop-out is gated off on desktop, where Tauri 2.11 denies
 * `window.open` and the call would be a dead button (see the
 * `POPOUT_DESKTOP_ENABLED` comment in popout.ts).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildPopupUrl,
  isPopupWindow,
  isPopoutSupported,
  isTauriDesktop,
  openPopupWindow,
  POPUP_WINDOW_FEATURES,
} from "./popout";

function stubWindow(opts: {
  origin: string;
  href: string;
  search: string;
  tauri?: boolean;
  open?: ReturnType<typeof vi.fn>;
}) {
  const location = {
    origin: opts.origin,
    href: opts.href,
    search: opts.search,
    hostname: new URL(opts.origin).hostname,
  };
  vi.stubGlobal(
    "window",
    opts.tauri
      ? { location, __TAURI_INTERNALS__: {}, open: opts.open ?? vi.fn() }
      : { location, open: opts.open ?? vi.fn() },
  );
  return (globalThis as unknown as { window: { open: ReturnType<typeof vi.fn> } }).window.open;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isPopupWindow", () => {
  it("is true for ?popup=1", () => {
    stubWindow({
      origin: "https://sols-knowly.vercel.app",
      href: "https://sols-knowly.vercel.app/decks/abc?popup=1",
      search: "?popup=1",
    });
    expect(isPopupWindow()).toBe(true);
  });

  it("is true when popup=1 sits among other params", () => {
    stubWindow({
      origin: "https://sols-knowly.vercel.app",
      href: "https://sols-knowly.vercel.app/decks/abc?deck=abc&popup=1",
      search: "?deck=abc&popup=1",
    });
    expect(isPopupWindow()).toBe(true);
  });

  it("is false for ?popup=0", () => {
    stubWindow({
      origin: "https://sols-knowly.vercel.app",
      href: "https://sols-knowly.vercel.app/decks/abc?popup=0",
      search: "?popup=0",
    });
    expect(isPopupWindow()).toBe(false);
  });

  it("is false with no query string", () => {
    stubWindow({
      origin: "https://sols-knowly.vercel.app",
      href: "https://sols-knowly.vercel.app/decks/abc",
      search: "",
    });
    expect(isPopupWindow()).toBe(false);
  });

  it("is false when there is no window (SSR)", () => {
    expect(isPopupWindow()).toBe(false);
  });
});

describe("buildPopupUrl", () => {
  it("adds popup=1 to the current URL and preserves path and params", () => {
    stubWindow({
      origin: "https://sols-knowly.vercel.app",
      href: "https://sols-knowly.vercel.app/decks/abc?deck=abc",
      search: "?deck=abc",
    });
    expect(buildPopupUrl()).toBe("https://sols-knowly.vercel.app/decks/abc?deck=abc&popup=1");
  });

  it("resolves a given href against the current origin", () => {
    stubWindow({
      origin: "https://sols-knowly.vercel.app",
      href: "https://sols-knowly.vercel.app/dashboard",
      search: "",
    });
    expect(buildPopupUrl("/study/deck-1?part=2")).toBe(
      "https://sols-knowly.vercel.app/study/deck-1?part=2&popup=1",
    );
  });

  it("overwrites an existing popup value instead of duplicating it", () => {
    stubWindow({
      origin: "https://sols-knowly.vercel.app",
      href: "https://sols-knowly.vercel.app/chat?popup=0",
      search: "?popup=0",
    });
    expect(buildPopupUrl()).toBe("https://sols-knowly.vercel.app/chat?popup=1");
  });

  it("returns an empty string when there is no window (SSR)", () => {
    expect(buildPopupUrl()).toBe("");
  });
});

describe("openPopupWindow (web)", () => {
  it("opens the popup URL with the popup features string and returns the window ref", () => {
    const fakeWindow = { closed: false };
    const open = vi.fn(() => fakeWindow);
    stubWindow({
      origin: "https://sols-knowly.vercel.app",
      href: "https://sols-knowly.vercel.app/chat",
      search: "",
      open,
    });
    expect(openPopupWindow()).toBe(fakeWindow);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(
      "https://sols-knowly.vercel.app/chat?popup=1",
      "_blank",
      "popup=1,width=1100,height=800",
    );
    expect(POPUP_WINDOW_FEATURES).toBe("popup=1,width=1100,height=800");
  });

  it("opens the given href instead of the current page", () => {
    const open = vi.fn(() => null);
    stubWindow({
      origin: "https://sols-knowly.vercel.app",
      href: "https://sols-knowly.vercel.app/dashboard",
      search: "",
      open,
    });
    openPopupWindow("/decks/abc");
    expect(open).toHaveBeenCalledWith(
      "https://sols-knowly.vercel.app/decks/abc?popup=1",
      "_blank",
      "popup=1,width=1100,height=800",
    );
  });
});

describe("desktop gate", () => {
  it("treats the Tauri desktop app as desktop, and pop-out as unsupported", () => {
    stubWindow({
      origin: "http://localhost:1420",
      href: "http://localhost:1420/dashboard",
      search: "",
      tauri: true,
    });
    expect(isTauriDesktop()).toBe(true);
    expect(isPopoutSupported()).toBe(false);
  });

  it("returns null from openPopupWindow on desktop without calling window.open", () => {
    const open = vi.fn(() => ({}));
    stubWindow({
      origin: "http://localhost:1420",
      href: "http://localhost:1420/dashboard",
      search: "",
      tauri: true,
      open,
    });
    expect(openPopupWindow()).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it("treats a plain localhost browser as web, not desktop", () => {
    stubWindow({
      origin: "http://localhost:5173",
      href: "http://localhost:5173/dashboard",
      search: "",
    });
    expect(isTauriDesktop()).toBe(false);
    expect(isPopoutSupported()).toBe(true);
  });

  it("treats the deployed web app as web", () => {
    stubWindow({
      origin: "https://sols-knowly.vercel.app",
      href: "https://sols-knowly.vercel.app/dashboard",
      search: "",
    });
    expect(isTauriDesktop()).toBe(false);
    expect(isPopoutSupported()).toBe(true);
  });
});
