import { afterEach, describe, expect, it, vi } from "vitest";
import { dataUrlToBlob, downloadOrShare, shouldUseShareSheet } from "./download-or-share";

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1";
const IPAD_UA =
  "Mozilla/5.0 (iPad; CPU OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1";
const IPADOS_AS_MAC_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15";
const ANDROID_WEBVIEW_UA =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230705.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/115.0.0.0 Mobile Safari/537.36";
const ANDROID_CHROME_UA =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.5790.166 Mobile Safari/537.36";
const DESKTOP_CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("shouldUseShareSheet", () => {
  it("is true on iPhone and iPad", () => {
    expect(shouldUseShareSheet(IPHONE_UA, 5)).toBe(true);
    expect(shouldUseShareSheet(IPAD_UA, 5)).toBe(true);
  });

  it("is true on iPadOS reporting as Macintosh with touch", () => {
    expect(shouldUseShareSheet(IPADOS_AS_MAC_UA, 5)).toBe(true);
  });

  it("is false on a real Mac without touch", () => {
    expect(shouldUseShareSheet(IPADOS_AS_MAC_UA, 0)).toBe(false);
  });

  it("is true in an Android WebView but false in Android Chrome", () => {
    expect(shouldUseShareSheet(ANDROID_WEBVIEW_UA, 5)).toBe(true);
    expect(shouldUseShareSheet(ANDROID_CHROME_UA, 5)).toBe(false);
  });

  it("is false on desktop Chrome", () => {
    expect(shouldUseShareSheet(DESKTOP_CHROME_UA, 0)).toBe(false);
  });
});

describe("dataUrlToBlob", () => {
  it("decodes a base64 PNG data URL with its MIME type", async () => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const base64 = btoa(String.fromCharCode(...bytes));
    const blob = dataUrlToBlob(`data:image/png;base64,${base64}`);
    expect(blob.type).toBe("image/png");
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
  });

  it("decodes a non-base64 data URL", async () => {
    const blob = dataUrlToBlob("data:text/plain,hello%20world");
    expect(blob.type).toBe("text/plain");
    expect(await blob.text()).toBe("hello world");
  });
});

function stubAnchorDownload() {
  const anchor = { click: vi.fn(), remove: vi.fn(), href: "", download: "" };
  vi.stubGlobal("document", {
    createElement: () => anchor,
    body: { appendChild: vi.fn(), removeChild: vi.fn() },
  });
  vi.stubGlobal("window", {
    setTimeout: (fn: (...args: unknown[]) => void) => {
      fn();
      return 0;
    },
  });
  return anchor;
}

describe("downloadOrShare", () => {
  it("uses the share sheet on iOS when the file can be shared", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", {
      userAgent: IPHONE_UA,
      maxTouchPoints: 5,
      canShare: () => true,
      share,
    });
    const anchor = stubAnchorDownload();
    const blob = new Blob(["{}"], { type: "application/json" });

    expect(await downloadOrShare(blob, "knowly-backup.json")).toBe("shared");
    expect(share).toHaveBeenCalledOnce();
    const sharedFile = share.mock.calls[0][0].files[0] as File;
    expect(sharedFile.name).toBe("knowly-backup.json");
    expect(sharedFile.type).toBe("application/json");
    expect(anchor.click).not.toHaveBeenCalled();
  });

  it("reports cancelled when the user dismisses the share sheet, with no fallback download", async () => {
    vi.stubGlobal("navigator", {
      userAgent: IPHONE_UA,
      maxTouchPoints: 5,
      canShare: () => true,
      share: vi.fn().mockRejectedValue(new DOMException("Share cancelled", "AbortError")),
    });
    const anchor = stubAnchorDownload();

    expect(await downloadOrShare(new Blob(["{}"]), "x.json")).toBe("cancelled");
    expect(anchor.click).not.toHaveBeenCalled();
  });

  it("reports download-requested, not downloaded, when sharing fails on a share-first device", async () => {
    vi.stubGlobal("navigator", {
      userAgent: IPHONE_UA,
      maxTouchPoints: 5,
      canShare: () => true,
      share: vi.fn().mockRejectedValue(new DOMException("Not allowed", "NotAllowedError")),
    });
    const anchor = stubAnchorDownload();

    expect(await downloadOrShare(new Blob(["{}"]), "x.json")).toBe("download-requested");
    expect(anchor.click).toHaveBeenCalledOnce();
    expect(anchor.download).toBe("x.json");
  });

  it("uses the anchor download directly on desktop", async () => {
    vi.stubGlobal("navigator", {
      userAgent: DESKTOP_CHROME_UA,
      maxTouchPoints: 0,
      canShare: () => true,
      share: vi.fn(),
    });
    const anchor = stubAnchorDownload();

    expect(await downloadOrShare(new Blob(["{}"]), "x.json")).toBe("downloaded");
    expect(anchor.click).toHaveBeenCalledOnce();
  });

  it("reports download-requested on iOS when the file cannot be shared", async () => {
    vi.stubGlobal("navigator", {
      userAgent: IPHONE_UA,
      maxTouchPoints: 5,
      canShare: () => false,
      share: vi.fn(),
    });
    const anchor = stubAnchorDownload();

    expect(await downloadOrShare(new Blob(["{}"]), "x.json")).toBe("download-requested");
    expect(anchor.click).toHaveBeenCalledOnce();
  });
});
