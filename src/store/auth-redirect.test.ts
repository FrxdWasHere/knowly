import { afterEach, describe, expect, it, vi } from "vitest";
import { getEmailAuthRedirectUrl, isDesktopApp } from "./auth";

/**
 * Bug-bash-2 bug #2 (desktop half): email auth links must redirect back
 * into the desktop app via the `knowly://` scheme instead of the local
 * http origin, or the link signs in a throwaway system-browser copy.
 * Written against the fix first and must fail on unfixed code.
 */

function stubWindow(origin: string, hostname: string, tauri = false) {
  vi.stubGlobal(
    "window",
    tauri
      ? { location: { origin, hostname }, __TAURI_INTERNALS__: {} }
      : { location: { origin, hostname } },
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isDesktopApp", () => {
  it("is true in the Tauri webview", () => {
    stubWindow("http://127.0.0.1:3000", "127.0.0.1", true);
    expect(isDesktopApp()).toBe(true);
  });

  it("is false in a plain browser, even on localhost", () => {
    stubWindow("http://127.0.0.1:3000", "127.0.0.1");
    expect(isDesktopApp()).toBe(false);
    stubWindow("http://localhost:5173", "localhost");
    expect(isDesktopApp()).toBe(false);
  });

  it("is false in a hosted web context", () => {
    stubWindow("https://sols-knowly.vercel.app", "sols-knowly.vercel.app");
    expect(isDesktopApp()).toBe(false);
  });

  it("is false with no window (SSR)", () => {
    expect(isDesktopApp()).toBe(false);
  });
});

describe("getEmailAuthRedirectUrl", () => {
  it("uses the knowly:// scheme on desktop so the link re-opens the app", () => {
    stubWindow("http://127.0.0.1:3000", "127.0.0.1", true);
    expect(getEmailAuthRedirectUrl("/auth/callback")).toBe("knowly://auth/callback");
    expect(getEmailAuthRedirectUrl("/auth/reset-password")).toBe("knowly://auth/reset-password");
  });

  it("keeps the http(s) origin on the web", () => {
    stubWindow("https://sols-knowly.vercel.app", "sols-knowly.vercel.app");
    expect(getEmailAuthRedirectUrl("/auth/callback")).toBe(
      "https://sols-knowly.vercel.app/auth/callback",
    );
    expect(getEmailAuthRedirectUrl("/auth/reset-password")).toBe(
      "https://sols-knowly.vercel.app/auth/reset-password",
    );
  });

  it("keeps the http origin for a plain browser on localhost (no dead knowly:// link)", () => {
    stubWindow("http://localhost:5173", "localhost");
    expect(getEmailAuthRedirectUrl("/auth/callback")).toBe("http://localhost:5173/auth/callback");
  });

  it("falls back to the bare path with no window", () => {
    expect(getEmailAuthRedirectUrl("/auth/callback")).toBe("/auth/callback");
  });
});
