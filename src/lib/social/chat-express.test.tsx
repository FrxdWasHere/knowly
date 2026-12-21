/**
 * Chat expression & media tests (theme C).
 *
 * Pure helpers, the reaction grouping/toggle, the OG parser, the
 * demo reaction mirrors (against a stubbed localStorage seed — the
 * live DB is never touched), and renderToStaticMarkup checks for the
 * reaction row, link preview card, media renderer and voice player.
 * Supabase-backed paths (upload, server toggle, Tenor, edge function)
 * are not unit-tested here — they need a backend and Fred's
 * two-account check; the pure and demo paths they build on are.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { buildSampleSocial } from "../sample-social";
import { ChatLinkPreview } from "@/components/social/chat-link-preview";
import { ChatMessageMedia } from "@/components/social/chat-message-media";
import { ChatReactionsRow } from "@/components/social/chat-reactions";
import { VoiceNotePlayer } from "@/components/social/chat-voice-note";
import {
  CHAT_STICKERS,
  classifyChatFile,
  demoListReactions,
  demoToggleReaction,
  extractUrls,
  findSticker,
  firstUrlInText,
  formatFileSize,
  formatVoiceDuration,
  groupReactions,
  mediaDefaultBody,
  parseOpenGraph,
  toggleReactionLocal,
  validateChatFile,
} from "./chat-express";
import { getDemoSocial, loadDemoSocial } from "./demo-social";
import type { ChatMessage, ChatMessageReaction } from "./types";

type LocalStorageMock = {
  values: Map<string, string>;
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  clear: () => void;
  key: (index: number) => string | null;
  readonly length: number;
};

function makeLocalStorageMock(): LocalStorageMock {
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
  vi.stubGlobal("window", { localStorage: storage });
  loadDemoSocial(buildSampleSocial(Date.parse("2026-12-07T12:00:00Z")));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "msg-1",
    thread_id: "thread-1",
    sender_id: "user-a",
    body: "Hello",
    created_at: "2026-12-07T12:00:00Z",
    ...overrides,
  };
}

describe("validateChatFile", () => {
  it("accepts images within the 5 MB cap", () => {
    expect(validateChatFile({ name: "pic.png", type: "image/png", size: 4 * 1024 * 1024 })).toEqual(
      { ok: true, kind: "image" },
    );
  });

  it("keeps the 5 MB image cap", () => {
    const result = validateChatFile({ name: "big.png", type: "image/png", size: 6 * 1024 * 1024 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/5 MB/);
  });

  it("accepts video up to 50 MB and rejects above it", () => {
    expect(
      validateChatFile({ name: "clip.mp4", type: "video/mp4", size: 40 * 1024 * 1024 }),
    ).toEqual({ ok: true, kind: "video" });
    const over = validateChatFile({ name: "clip.mp4", type: "video/mp4", size: 60 * 1024 * 1024 });
    expect(over.ok).toBe(false);
  });

  it("treats other files as file kind with a 25 MB cap", () => {
    expect(validateChatFile({ name: "notes.pdf", type: "application/pdf", size: 1024 })).toEqual({
      ok: true,
      kind: "file",
    });
    expect(
      validateChatFile({ name: "notes.pdf", type: "application/pdf", size: 30 * 1024 * 1024 }).ok,
    ).toBe(false);
  });

  it("refuses executables and scripts", () => {
    const result = validateChatFile({
      name: "setup.exe",
      type: "application/octet-stream",
      size: 100,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/executables/);
  });

  it("refuses empty files", () => {
    expect(validateChatFile({ name: "empty.png", type: "image/png", size: 0 }).ok).toBe(false);
  });
});

describe("classifyChatFile", () => {
  it("classifies image, video and audio; anything else is not media", () => {
    expect(classifyChatFile({ type: "image/webp" })).toBe("image");
    expect(classifyChatFile({ type: "video/webm" })).toBe("video");
    expect(classifyChatFile({ type: "audio/webm" })).toBe("voice");
    expect(classifyChatFile({ type: "application/pdf" })).toBe(null);
  });
});

describe("formatFileSize / formatVoiceDuration", () => {
  it("formats bytes", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(1536)).toBe("1.5 KB");
    expect(formatFileSize(2.5 * 1024 * 1024)).toBe("2.5 MB");
  });

  it("formats voice durations as m:ss", () => {
    expect(formatVoiceDuration(0)).toBe("0:00");
    expect(formatVoiceDuration(7000)).toBe("0:07");
    expect(formatVoiceDuration(65000)).toBe("1:05");
    expect(formatVoiceDuration(754000)).toBe("12:34");
  });
});

describe("extractUrls / firstUrlInText", () => {
  it("finds urls, trims trailing punctuation, dedupes", () => {
    expect(extractUrls("see https://example.com/a, and https://example.com/a.")).toEqual([
      "https://example.com/a",
    ]);
    expect(extractUrls("no links here")).toEqual([]);
  });

  it("firstUrlInText returns the first url or null", () => {
    expect(firstUrlInText("try https://a.com then https://b.com")).toBe("https://a.com");
    expect(firstUrlInText("nothing")).toBe(null);
  });
});

describe("mediaDefaultBody", () => {
  it("labels each kind so sendMessage always has a body", () => {
    expect(mediaDefaultBody("image")).toBe("📷 Photo");
    expect(mediaDefaultBody("video")).toBe("🎥 Video");
    expect(mediaDefaultBody("voice", { duration_ms: 12000 })).toBe("🎤 Voice note (0:12)");
    expect(mediaDefaultBody("file", { name: "notes.pdf" })).toBe("📎 notes.pdf");
    expect(mediaDefaultBody("sticker", { name: "Party" })).toBe("Sticker: Party");
    expect(mediaDefaultBody("gif")).toBe("GIF");
  });
});

describe("groupReactions / toggleReactionLocal", () => {
  const reactions: ChatMessageReaction[] = [
    { message_id: "m1", user_id: "u1", emoji: "❤️", created_at: "2026-12-07T00:00:00Z" },
    { message_id: "m1", user_id: "u2", emoji: "❤️", created_at: "2026-12-07T00:01:00Z" },
    { message_id: "m1", user_id: "u2", emoji: "😂", created_at: "2026-12-07T00:02:00Z" },
  ];

  it("groups by emoji, most-used first, marks mine", () => {
    const groups = groupReactions(reactions, "u2");
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ emoji: "❤️", count: 2, mine: true });
    expect(groups[1]).toMatchObject({ emoji: "😂", count: 1, mine: true });
    expect(groupReactions(reactions, "u1")[0].mine).toBe(true);
    expect(groupReactions(reactions, "u9")[0].mine).toBe(false);
  });

  it("toggles: adds when absent, removes when present", () => {
    const added = toggleReactionLocal(reactions, "m1", "u9", "🔥");
    expect(added).toHaveLength(4);
    const removed = toggleReactionLocal(added, "m1", "u9", "🔥");
    expect(removed).toHaveLength(3);
    const unreacted = toggleReactionLocal(reactions, "m1", "u1", "❤️");
    expect(unreacted).toHaveLength(2);
  });
});

describe("parseOpenGraph", () => {
  const html = `
    <html><head>
      <meta property="og:title" content="Knowly &amp; Friends">
      <meta property="og:description" content="Study together.">
      <meta property="og:image" content="/og.png">
      <meta property="og:site_name" content="Knowly">
      <title>Fallback title</title>
    </head></html>`;

  it("reads og tags, decodes entities, resolves relative images", () => {
    const preview = parseOpenGraph(html, "https://example.com/page");
    expect(preview).toEqual({
      url: "https://example.com/page",
      title: "Knowly & Friends",
      description: "Study together.",
      image_url: "https://example.com/og.png",
      site_name: "Knowly",
    });
  });

  it("falls back to <title> and twitter tags", () => {
    const preview = parseOpenGraph(
      `<html><head><title>Plain page</title><meta name="twitter:image" content="https://x.com/i.png"></head></html>`,
      "https://example.com/",
    );
    expect(preview.title).toBe("Plain page");
    expect(preview.image_url).toBe("https://x.com/i.png");
    expect(preview.description).toBeUndefined();
  });

  it("returns just the url for a page with no tags", () => {
    expect(parseOpenGraph("<html><head></head></html>", "https://example.com/")).toEqual({
      url: "https://example.com/",
    });
  });
});

describe("stickers", () => {
  it("has unique ids and every sticker resolves", () => {
    const ids = CHAT_STICKERS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(CHAT_STICKERS.length).toBeGreaterThanOrEqual(20);
    for (const sticker of CHAT_STICKERS) {
      expect(findSticker(sticker.id)).toEqual(sticker);
    }
    expect(findSticker("nope")).toBe(null);
  });
});

describe("demo reactions", () => {
  it("toggles a reaction in the blob and lists it back", () => {
    const data = getDemoSocial();
    expect(data).not.toBe(null);
    const target = data!.messages[0];
    expect(target).toBeDefined();

    const added = demoToggleReaction(target.id, "❤️");
    expect(added.ok).toBe(true);
    if (added.ok) {
      expect(added.data).toHaveLength(1);
      expect(added.data[0]).toMatchObject({ message_id: target.id, emoji: "❤️" });
    }
    // Persisted in the blob.
    expect(getDemoSocial()!.reactions ?? []).toHaveLength(1);

    const listed = demoListReactions([target.id]);
    expect(listed.ok).toBe(true);
    if (listed.ok) expect(listed.data).toHaveLength(1);

    // Toggle again removes it.
    const removed = demoToggleReaction(target.id, "❤️");
    expect(removed.ok).toBe(true);
    if (removed.ok) expect(removed.data).toHaveLength(0);
    expect(getDemoSocial()!.reactions ?? []).toHaveLength(0);
  });

  it("reactions on other messages are untouched", () => {
    const data = getDemoSocial();
    const [first, second] = data!.messages;
    demoToggleReaction(first.id, "🔥");
    demoToggleReaction(second.id, "😂");
    const listed = demoListReactions([first.id, second.id]);
    if (listed.ok) {
      expect(listed.data.map((r) => r.emoji).sort()).toEqual(["🔥", "😂"]);
    }
    const onlyFirst = demoListReactions([first.id]);
    if (onlyFirst.ok) expect(onlyFirst.data.map((r) => r.emoji)).toEqual(["🔥"]);
  });
});

describe("ChatReactionsRow", () => {
  it("renders pills with counts and marks my reaction", () => {
    const reactions: ChatMessageReaction[] = [
      { message_id: "m1", user_id: "u1", emoji: "❤️", created_at: "2026-12-07T00:00:00Z" },
      { message_id: "m1", user_id: "u2", emoji: "❤️", created_at: "2026-12-07T00:01:00Z" },
    ];
    const html = renderToStaticMarkup(
      <ChatReactionsRow reactions={reactions} myId="u1" onToggle={() => {}} />,
    );
    expect(html).toContain("❤️");
    expect(html).toContain(">2<");
    expect(html).toContain('aria-pressed="true"');
  });

  it("renders nothing with no reactions", () => {
    expect(
      renderToStaticMarkup(<ChatReactionsRow reactions={[]} myId="u1" onToggle={() => {}} />),
    ).toBe("");
  });
});

describe("ChatLinkPreview", () => {
  it("renders title, description, image and domain", () => {
    const html = renderToStaticMarkup(
      <ChatLinkPreview
        preview={{
          url: "https://example.com/page",
          title: "A great page",
          description: "Read this.",
          image_url: "https://example.com/og.png",
          site_name: "Example",
        }}
      />,
    );
    expect(html).toContain("A great page");
    expect(html).toContain("Read this.");
    expect(html).toContain("https://example.com/og.png");
    expect(html).toContain("Example");
    expect(html).toContain("https://example.com/page");
  });

  it("renders nothing with no usable content", () => {
    expect(
      renderToStaticMarkup(<ChatLinkPreview preview={{ url: "https://example.com/" }} />),
    ).toBe("");
  });
});

describe("ChatMessageMedia", () => {
  it("renders an image preview", () => {
    const html = renderToStaticMarkup(
      <ChatMessageMedia
        message={message({
          kind: "image",
          attachment_url: "https://x.com/a.png",
          body: "📷 Photo",
        })}
      />,
    );
    expect(html).toContain("https://x.com/a.png");
  });

  it("renders a video player", () => {
    const html = renderToStaticMarkup(
      <ChatMessageMedia
        message={message({
          kind: "video",
          attachment_url: "https://x.com/c.mp4",
          body: "🎥 Video",
        })}
      />,
    );
    expect(html).toContain("<video");
    expect(html).toContain("https://x.com/c.mp4");
  });

  it("renders a file card with name and size", () => {
    const html = renderToStaticMarkup(
      <ChatMessageMedia
        message={message({
          kind: "file",
          attachment_url: "https://x.com/notes.pdf",
          attachment_meta: { name: "notes.pdf", size_bytes: 1536, mime: "application/pdf" },
          body: "📎 notes.pdf",
        })}
      />,
    );
    expect(html).toContain("notes.pdf");
    expect(html).toContain("1.5 KB");
    expect(html).toContain("Download");
  });

  it("renders a sticker large", () => {
    const html = renderToStaticMarkup(
      <ChatMessageMedia
        message={message({
          kind: "sticker",
          attachment_url: "sticker://party",
          body: "Sticker: Party",
        })}
      />,
    );
    expect(html).toContain("🥳");
  });

  it("renders a voice player and a gif", () => {
    const voice = renderToStaticMarkup(
      <ChatMessageMedia
        message={message({
          kind: "voice",
          attachment_url: "https://x.com/v.webm",
          attachment_meta: { duration_ms: 12000 },
          body: "🎤 Voice note (0:12)",
        })}
      />,
    );
    expect(voice).toContain("<audio");
    expect(voice).toContain("0:12");
    const gif = renderToStaticMarkup(
      <ChatMessageMedia
        message={message({ kind: "gif", attachment_url: "https://x.com/g.gif", body: "GIF" })}
      />,
    );
    expect(gif).toContain("https://x.com/g.gif");
  });

  it("renders nothing for a plain text message", () => {
    expect(renderToStaticMarkup(<ChatMessageMedia message={message()} />)).toBe("");
  });
});

describe("VoiceNotePlayer", () => {
  it("renders play, seek and speed controls with the duration", () => {
    const html = renderToStaticMarkup(
      <VoiceNotePlayer src="https://x.com/v.webm" durationMs={45000} />,
    );
    expect(html).toContain("<audio");
    expect(html).toContain("Play voice note");
    expect(html).toContain("0:45");
    expect(html).toContain("1x");
    expect(html).toContain('type="range"');
  });
});
