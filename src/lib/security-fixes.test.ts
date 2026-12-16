/**
 * Security audit fold-in regressions (13 Dec 2026): SEC-09 blocked
 * web-content uploads, SEC-15 attachment path parsing, SEC-36 URL
 * allowlist.
 */
import { describe, expect, it } from "vitest";
import { validateChatFile } from "./social/chat-express";
import { legacyChatAttachmentPath } from "./social/chat-attachments";
import { isSafeColor, isSafeHttpsUrl, isSafeImageDataUrl, isSafeVoiceUrl } from "./safe-url";

describe("SEC-09 chat file validation", () => {
  it("refuses html/svg/xhtml/xml by extension and by MIME", () => {
    for (const name of ["page.html", "page.htm", "icon.svg", "doc.xhtml", "data.xml"]) {
      expect(validateChatFile({ name, type: "application/octet-stream", size: 10 }).ok).toBe(false);
    }
    expect(validateChatFile({ name: "page.txt", type: "text/html", size: 10 }).ok).toBe(false);
    expect(validateChatFile({ name: "icon.png", type: "image/svg+xml", size: 10 }).ok).toBe(false);
  });

  it("still accepts ordinary documents and images", () => {
    expect(validateChatFile({ name: "notes.pdf", type: "application/pdf", size: 10 })).toEqual({
      ok: true,
      kind: "file",
    });
    expect(validateChatFile({ name: "photo.jpg", type: "image/jpeg", size: 10 })).toEqual({
      ok: true,
      kind: "image",
    });
  });
});

describe("SEC-15 chat attachment path parsing", () => {
  it("only returns chat-attachments paths", () => {
    expect(
      legacyChatAttachmentPath(
        "https://x.supabase.co/storage/v1/object/public/knowly-images/chat-attachments/t1/abc.pdf",
      ),
    ).toBe("chat-attachments/t1/abc.pdf");
    expect(
      legacyChatAttachmentPath(
        "https://x.supabase.co/storage/v1/object/public/knowly-images/banners/u1/abc.jpg",
      ),
    ).toBeNull();
    expect(legacyChatAttachmentPath("https://evil.example/file.pdf")).toBeNull();
  });
});

describe("SEC-36 safe URL allowlist", () => {
  it("allows https only", () => {
    expect(isSafeHttpsUrl("https://example.com/a.png")).toBe(true);
    expect(isSafeHttpsUrl("http://example.com/a.png")).toBe(false);
    expect(isSafeHttpsUrl("data:text/html;base64,PHNjcmlwdD4=")).toBe(false);
    expect(isSafeHttpsUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpsUrl(null)).toBe(false);
  });

  it("voice allows data:audio but nothing else extra", () => {
    expect(isSafeVoiceUrl("data:audio/webm;base64,AAAA")).toBe(true);
    expect(isSafeVoiceUrl("data:text/html;base64,AAAA")).toBe(false);
    expect(isSafeVoiceUrl("https://example.com/v.webm")).toBe(true);
  });
});

describe("pack pass: colour and wallpaper allowlists", () => {
  it("accepts hex and internal CSS vars only", () => {
    expect(isSafeColor("#5fd38a")).toBe(true);
    expect(isSafeColor("var(--deck-3)")).toBe(true);
    expect(isSafeColor("url(http://192.168.1.1/track)")).toBe(false);
    expect(isSafeColor("red} } body{background:url(x)}")).toBe(false);
    expect(isSafeColor("expression(alert(1))")).toBe(false);
  });
  it("accepts raster data URLs only for wallpaper", () => {
    expect(isSafeImageDataUrl("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
    expect(isSafeImageDataUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
    expect(isSafeImageDataUrl('x"),url(http://192.168.1.1/y')).toBe(false);
  });
});
