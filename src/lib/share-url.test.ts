import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildShareUrl,
  DESKTOP_SHARE_BASE_URL,
  getShareBaseUrl,
  isDesktopEnvironment,
} from "./share-url";

/**
 * Bug-bash-1 bug 4 (requirements 1.4 / 2.4, preservation 3.3):
 * sharing from the desktop app (localhost) must generate links on the
 * hardcoded production base URL, while web sharing keeps using
 * window.location.origin.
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

describe("isDesktopEnvironment", () => {
  it("treats the Tauri desktop app as desktop even on a non-localhost origin", () => {
    stubWindow("https://sols-knowly.vercel.app", "sols-knowly.vercel.app", true);
    expect(isDesktopEnvironment()).toBe(true);
  });

  it("treats localhost as a desktop/local environment", () => {
    stubWindow("http://localhost:5173", "localhost");
    expect(isDesktopEnvironment()).toBe(true);
  });

  it("treats 127.0.0.1 as a desktop/local environment", () => {
    stubWindow("http://127.0.0.1:3000", "127.0.0.1");
    expect(isDesktopEnvironment()).toBe(true);
  });

  it("treats the deployed web app as web, not desktop", () => {
    stubWindow("https://sols-knowly.vercel.app", "sols-knowly.vercel.app");
    expect(isDesktopEnvironment()).toBe(false);
  });

  it("treats another hosted web origin as web, not desktop", () => {
    stubWindow("https://app.example.com", "app.example.com");
    expect(isDesktopEnvironment()).toBe(false);
  });

  it("returns false when there is no window (SSR)", () => {
    expect(isDesktopEnvironment()).toBe(false);
  });
});

describe("getShareBaseUrl", () => {
  it("uses the hardcoded production URL for the desktop app on localhost", () => {
    stubWindow("http://localhost:5173", "localhost");
    expect(getShareBaseUrl()).toBe(DESKTOP_SHARE_BASE_URL);
    expect(getShareBaseUrl()).toBe("https://sols-knowly.vercel.app");
  });

  it("uses the hardcoded production URL for the Tauri app", () => {
    stubWindow("https://sols-knowly.vercel.app", "sols-knowly.vercel.app", true);
    expect(getShareBaseUrl()).toBe("https://sols-knowly.vercel.app");
  });

  it("keeps using window.location.origin for web sharing", () => {
    stubWindow("https://sols-knowly.vercel.app", "sols-knowly.vercel.app");
    expect(getShareBaseUrl()).toBe("https://sols-knowly.vercel.app");
    stubWindow("https://app.example.com", "app.example.com");
    expect(getShareBaseUrl()).toBe("https://app.example.com");
  });

  it("returns an empty string when there is no window", () => {
    expect(getShareBaseUrl()).toBe("");
  });
});

describe("buildShareUrl", () => {
  it("builds a working production link in a desktop/localhost context", () => {
    stubWindow("http://localhost:5173", "localhost");
    expect(buildShareUrl("abc123")).toBe("https://sols-knowly.vercel.app/share/abc123");
    expect(buildShareUrl("abc123")).not.toContain("localhost");
  });

  it("builds a link on the web origin in a web context", () => {
    stubWindow("https://app.example.com", "app.example.com");
    expect(buildShareUrl("abc123")).toBe("https://app.example.com/share/abc123");
  });

  it("returns an empty string without an identifier", () => {
    stubWindow("https://app.example.com", "app.example.com");
    expect(buildShareUrl(null)).toBe("");
    expect(buildShareUrl(undefined)).toBe("");
    expect(buildShareUrl("")).toBe("");
  });
});
