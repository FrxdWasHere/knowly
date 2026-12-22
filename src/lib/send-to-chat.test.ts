/**
 * Send-to-chat tests: body composition, share-reference parsing, and
 * `sendContentToChat` URL resolution (real + demo branches).
 *
 * The network and the demo blob are both mocked: share-links, chat,
 * demo-social and share-url are replaced with hoisted fakes, so the
 * live DB is never touched and no Supabase env vars are needed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  demoActive: false,
  loadShareLink: vi.fn(),
  saveShareLink: vi.fn(),
  sendMessage: vi.fn(),
  demoSaveShare: vi.fn(),
}));

vi.mock("@/lib/share-links", () => ({
  loadShareLink: (...args: unknown[]) => mocks.loadShareLink(...args),
  saveShareLink: (...args: unknown[]) => mocks.saveShareLink(...args),
}));

vi.mock("@/lib/share-url", () => ({
  buildShareUrl: (identifier: string | null | undefined) =>
    identifier ? `https://example.test/share/${identifier}` : "",
}));

vi.mock("@/lib/social/chat", () => ({
  sendMessage: (...args: unknown[]) => mocks.sendMessage(...args),
}));

vi.mock("@/lib/social/demo-social", () => ({
  isDemoSocialActive: () => Promise.resolve(mocks.demoActive),
  demoSaveShare: (...args: unknown[]) => mocks.demoSaveShare(...args),
}));

import {
  composeShareMessageBody,
  extractDemoShareId,
  findShareLink,
  sendContentToChat,
  splitShareMessage,
  SEND_TO_CHAT_MAX_BODY,
} from "./send-to-chat";
import type { ShareSnapshot } from "@/lib/share-content";

const PAYLOAD: ShareSnapshot = { version: 1, resourceType: "deck", title: "Bio Deck" };

const SENT_MESSAGE = {
  id: "msg-1",
  thread_id: "thread-1",
  sender_id: "user-a",
  body: "",
  created_at: "2026-12-01T10:00:00Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.demoActive = false;
  mocks.sendMessage.mockResolvedValue({ ok: true, data: SENT_MESSAGE });
  mocks.demoSaveShare.mockReturnValue("share-demo-1");
  mocks.loadShareLink.mockResolvedValue(null);
  mocks.saveShareLink.mockResolvedValue({
    token: "new-token-abc",
    customSlug: null,
    visibility: "anyone",
    allowedEmails: [],
  });
});

describe("composeShareMessageBody", () => {
  it("joins prefix, title and URL on separate lines", () => {
    expect(
      composeShareMessageBody({
        title: "Bio Deck",
        shareUrl: "https://example.test/share/abc",
        messagePrefix: "Score: 8/10 (80%)",
      }),
    ).toBe("Score: 8/10 (80%)\nBio Deck\nhttps://example.test/share/abc");
  });

  it("omits an empty prefix without a leading blank line", () => {
    expect(
      composeShareMessageBody({ title: "Bio Deck", shareUrl: "https://example.test/share/abc" }),
    ).toBe("Bio Deck\nhttps://example.test/share/abc");
  });

  it("truncates a long prefix first and never touches the URL", () => {
    const body = composeShareMessageBody({
      title: "Bio Deck",
      shareUrl: "https://example.test/share/abc",
      messagePrefix: "x".repeat(3000),
    });
    expect(body.length).toBeLessThanOrEqual(SEND_TO_CHAT_MAX_BODY);
    expect(body.endsWith("https://example.test/share/abc")).toBe(true);
    expect(body).toContain("…");
  });

  it("truncates a huge title before dropping the URL", () => {
    const body = composeShareMessageBody({
      title: "T".repeat(3000),
      shareUrl: "https://example.test/share/abc",
    });
    expect(body.length).toBeLessThanOrEqual(SEND_TO_CHAT_MAX_BODY);
    expect(body.endsWith("https://example.test/share/abc")).toBe(true);
  });
});

describe("share-reference parsing", () => {
  it("extracts a demo-share id from the marker line", () => {
    expect(extractDemoShareId("Bio Deck\nknowly-share:demo:share-abc-123")).toBe("share-abc-123");
    expect(extractDemoShareId("plain message")).toBeNull();
  });

  it("finds a /share/<token> URL and its token", () => {
    expect(findShareLink("Bio Deck\nhttps://sols-knowly.vercel.app/share/abc123token")).toEqual({
      url: "https://sols-knowly.vercel.app/share/abc123token",
      token: "abc123token",
    });
    expect(findShareLink("no link here")).toBeNull();
  });

  it("splits a share message into text plus its reference", () => {
    const parts = splitShareMessage("Score: 8/10 (80%)\nBio Deck\nhttps://example.test/share/abc");
    expect(parts.text).toBe("Score: 8/10 (80%)\nBio Deck");
    expect(parts.shareLink?.token).toBe("abc");
    expect(parts.demoShareId).toBeNull();
  });

  it("drops the demo marker line and keeps the readable text", () => {
    const parts = splitShareMessage("Hey @jade\nBio Deck\nknowly-share:demo:share-1");
    expect(parts.text).toBe("Hey @jade\nBio Deck");
    expect(parts.demoShareId).toBe("share-1");
    expect(parts.shareLink).toBeNull();
  });

  it("leaves a plain message untouched", () => {
    const parts = splitShareMessage("hello @jade, how are you?");
    expect(parts).toEqual({
      text: "hello @jade, how are you?",
      shareLink: null,
      demoShareId: null,
    });
  });
});

describe("sendContentToChat", () => {
  const base = {
    resourceType: "deck" as const,
    resourceId: "deck-1",
    title: "Bio Deck",
    payload: PAYLOAD,
    threadId: "thread-1",
    ownerId: "user-a",
  };

  it("sends a caller-supplied URL without touching share links", async () => {
    const result = await sendContentToChat({ ...base, shareUrl: "https://example.test/share/abc" });
    expect(result.ok).toBe(true);
    expect(mocks.loadShareLink).not.toHaveBeenCalled();
    expect(mocks.saveShareLink).not.toHaveBeenCalled();
    expect(mocks.sendMessage).toHaveBeenCalledWith(
      "thread-1",
      "Bio Deck\nhttps://example.test/share/abc",
    );
  });

  it("carries a quiz score prefix ahead of the title and URL", async () => {
    await sendContentToChat({
      ...base,
      shareUrl: "https://example.test/share/abc",
      messagePrefix: "Score: 8/10 (80%)",
    });
    expect(mocks.sendMessage).toHaveBeenCalledWith(
      "thread-1",
      "Score: 8/10 (80%)\nBio Deck\nhttps://example.test/share/abc",
    );
  });

  it("reuses an existing share link instead of creating one", async () => {
    mocks.loadShareLink.mockResolvedValue({
      token: "existing-token",
      customSlug: null,
      visibility: "anyone",
      allowedEmails: [],
    });
    await sendContentToChat(base);
    expect(mocks.loadShareLink).toHaveBeenCalledWith("user-a", "deck", "deck-1");
    expect(mocks.saveShareLink).not.toHaveBeenCalled();
    expect(mocks.sendMessage).toHaveBeenCalledWith(
      "thread-1",
      "Bio Deck\nhttps://example.test/share/existing-token",
    );
  });

  it("prefers an existing custom slug over the random token", async () => {
    mocks.loadShareLink.mockResolvedValue({
      token: "existing-token",
      customSlug: "bio-review",
      visibility: "anyone",
      allowedEmails: [],
    });
    await sendContentToChat(base);
    expect(mocks.sendMessage).toHaveBeenCalledWith(
      "thread-1",
      "Bio Deck\nhttps://example.test/share/bio-review",
    );
  });

  it("creates an anyone-with-the-link link when none exists", async () => {
    await sendContentToChat(base);
    expect(mocks.saveShareLink).toHaveBeenCalledWith({
      ownerId: "user-a",
      resourceType: "deck",
      resourceId: "deck-1",
      title: "Bio Deck",
      payload: PAYLOAD,
      visibility: "anyone",
      allowedEmails: [],
    });
    expect(mocks.sendMessage).toHaveBeenCalledWith(
      "thread-1",
      "Bio Deck\nhttps://example.test/share/new-token-abc",
    );
  });

  it("reports unavailable with no owner and no supplied URL", async () => {
    const { ownerId: _ownerId, ...noOwner } = base;
    const result = await sendContentToChat(noOwner);
    expect(result).toEqual({
      ok: false,
      error: "unavailable",
      message: expect.stringContaining("Supabase-backed Knowly account"),
    });
    expect(mocks.sendMessage).not.toHaveBeenCalled();
  });

  it("reports a link-creation failure instead of sending", async () => {
    mocks.saveShareLink.mockRejectedValue(new Error("quota exceeded"));
    const result = await sendContentToChat(base);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBe("quota exceeded");
    expect(mocks.sendMessage).not.toHaveBeenCalled();
  });

  it("demo branch: stores the share in the blob and sends a marker body", async () => {
    mocks.demoActive = true;
    const result = await sendContentToChat(base);
    expect(result.ok).toBe(true);
    expect(mocks.demoSaveShare).toHaveBeenCalledWith({
      title: "Bio Deck",
      resourceType: "deck",
      payload: PAYLOAD,
    });
    expect(mocks.saveShareLink).not.toHaveBeenCalled();
    expect(mocks.loadShareLink).not.toHaveBeenCalled();
    const body = mocks.sendMessage.mock.calls[0][1] as string;
    expect(body).toBe("Bio Deck\nknowly-share:demo:share-demo-1");
    expect(body.length).toBeLessThanOrEqual(SEND_TO_CHAT_MAX_BODY);
  });

  it("demo branch: a supplied URL wins over the demo store", async () => {
    mocks.demoActive = true;
    await sendContentToChat({ ...base, shareUrl: "https://example.test/share/abc" });
    expect(mocks.demoSaveShare).not.toHaveBeenCalled();
  });
});
