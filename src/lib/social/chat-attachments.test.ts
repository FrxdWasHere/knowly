/**
 * Private chat-attachments bucket (split, 13 Dec 2026 — SEC-12/15):
 * marker parsing, legacy public-URL handling, signed-URL resolution
 * with cache, demo offline invariant, forward copy, unsend delete.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHAT_ATTACHMENT_BUCKET,
  chatAttachmentMarker,
  clearSignedUrlCache,
  copyChatAttachmentForForward,
  deleteChatAttachmentFile,
  legacyChatAttachmentPath,
  parseChatAttachmentMarker,
  resolveChatAttachmentUrl,
} from "./chat-attachments";

const THREAD = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";
const DEST = "33333333-3333-4333-8333-333333333333";
const PATH = `${THREAD}/${USER}/abc123.pdf`;
const MARKER = chatAttachmentMarker(PATH);

const mocks = vi.hoisted(() => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: null as any,
  demoActive: false,
}));

vi.mock("./social-client", () => ({
  getSocialClient: () => mocks.client,
  requireSocialUser: () =>
    Promise.resolve({ ok: true, userId: "22222222-2222-4222-8222-222222222222" }),
  socialError: (error: string, message: string) => ({ ok: false, error, message }),
}));

vi.mock("./demo-social", () => ({
  isDemoSocialActive: () => Promise.resolve(mocks.demoActive),
}));

function fakeClient() {
  const calls: Array<[string, ...unknown[]]> = [];
  const client = {
    storage: {
      from: (bucket: string) => ({
        createSignedUrl: (path: string, ttl: number) => {
          calls.push(["createSignedUrl", bucket, path, ttl]);
          return Promise.resolve({
            data: { signedUrl: `https://x.supabase.co/sign/${path}?token=t` },
            error: null,
          });
        },
        copy: (from: string, to: string) => {
          calls.push(["copy", bucket, from, to]);
          return Promise.resolve({ data: {}, error: null });
        },
        remove: (paths: string[]) => {
          calls.push(["remove", bucket, paths]);
          return Promise.resolve({
            data: paths.map((name) => ({ name })),
            error: null,
          });
        },
        list: (folder: string) => {
          calls.push(["list", bucket, folder]);
          return Promise.resolve({ data: [], error: null });
        },
      }),
    },
  };
  return { client, calls };
}

beforeEach(() => {
  clearSignedUrlCache();
  mocks.demoActive = false;
  mocks.client = null;
});

describe("marker parsing", () => {
  it("round-trips a well-formed path", () => {
    expect(parseChatAttachmentMarker(MARKER)).toBe(PATH);
  });

  it("rejects traversal, wrong shapes, and non-markers", () => {
    expect(parseChatAttachmentMarker("chat-attachment://../etc/passwd")).toBeNull();
    expect(parseChatAttachmentMarker(`chat-attachment://${THREAD}/file.pdf`)).toBeNull();
    expect(
      parseChatAttachmentMarker(`chat-attachment://${THREAD}/${USER}/../secret`),
    ).toBeNull();
    expect(parseChatAttachmentMarker("https://example.com/a.pdf")).toBeNull();
    expect(parseChatAttachmentMarker(null)).toBeNull();
  });
});

describe("legacy public URLs", () => {
  it("only returns chat-attachments paths from knowly-images", () => {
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
  });
});

describe("resolveChatAttachmentUrl", () => {
  it("exchanges a marker for a signed URL and caches it", async () => {
    const { client, calls } = fakeClient();
    mocks.client = client;
    const first = await resolveChatAttachmentUrl(MARKER);
    const second = await resolveChatAttachmentUrl(MARKER);
    expect(first).toContain("/sign/");
    expect(second).toBe(first);
    expect(calls).toEqual([["createSignedUrl", CHAT_ATTACHMENT_BUCKET, PATH, 3600]]);
  });

  it("passes legacy/external/demo values through untouched", async () => {
    const legacy =
      "https://x.supabase.co/storage/v1/object/public/knowly-images/chat-attachments/t1/a.pdf";
    expect(await resolveChatAttachmentUrl(legacy)).toBe(legacy);
    expect(await resolveChatAttachmentUrl("data:audio/webm;base64,AAAA")).toBe(
      "data:audio/webm;base64,AAAA",
    );
    expect(await resolveChatAttachmentUrl(null)).toBeNull();
  });

  it("never touches the network in the demo", async () => {
    const { client, calls } = fakeClient();
    mocks.client = client;
    mocks.demoActive = true;
    expect(await resolveChatAttachmentUrl(MARKER)).toBeNull();
    expect(calls).toEqual([]);
  });
});

describe("forward copy and unsend delete", () => {
  it("copies into the destination thread's uploader folder", async () => {
    const { client, calls } = fakeClient();
    mocks.client = client;
    const result = await copyChatAttachmentForForward(MARKER, DEST);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(parseChatAttachmentMarker(result.data)).toMatch(
        new RegExp(`^${DEST}/${USER}/.+\\.pdf$`),
      );
    }
    expect(calls[0][0]).toBe("copy");
    expect(calls[0][1]).toBe(CHAT_ATTACHMENT_BUCKET);
    expect(calls[0][2]).toBe(PATH);
  });

  it("passes legacy values through without copying", async () => {
    const legacy = "https://example.com/a.pdf";
    expect(await copyChatAttachmentForForward(legacy, DEST)).toEqual({
      ok: true,
      data: legacy,
    });
  });

  it("deletes from the right bucket for markers and legacy URLs", async () => {
    const { client, calls } = fakeClient();
    mocks.client = client;
    await expect(deleteChatAttachmentFile(MARKER)).resolves.toBe(true);
    await expect(
      deleteChatAttachmentFile(
        "https://x.supabase.co/storage/v1/object/public/knowly-images/chat-attachments/t1/a.pdf",
      ),
    ).resolves.toBe(true);
    await expect(deleteChatAttachmentFile("https://example.com/a.pdf")).resolves.toBe(true);
    expect(calls).toEqual([
      ["remove", CHAT_ATTACHMENT_BUCKET, [PATH]],
      ["remove", "knowly-images", ["chat-attachments/t1/a.pdf"]],
    ]);
  });

  it("reports failure when removal errors or the object survives", async () => {
    const failing = fakeClient();
    failing.client.storage.from = (() => ({
      remove: () => Promise.resolve({ data: null, error: { message: "denied" } }),
      list: () => Promise.resolve({ data: [], error: null }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    })) as any;
    mocks.client = failing.client;
    await expect(deleteChatAttachmentFile(MARKER)).resolves.toBe(false);

    // Empty remove result + object still listed = RLS silently
    // refused; must not claim erasure.
    const surviving = fakeClient();
    surviving.client.storage.from = (() => ({
      remove: () => Promise.resolve({ data: [], error: null }),
      list: () => Promise.resolve({ data: [{ name: "abc123.pdf" }], error: null }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    })) as any;
    mocks.client = surviving.client;
    await expect(deleteChatAttachmentFile(MARKER)).resolves.toBe(false);

    // Empty remove result + object absent = already gone, verified.
    const gone = fakeClient();
    gone.client.storage.from = (() => ({
      remove: () => Promise.resolve({ data: [], error: null }),
      list: () => Promise.resolve({ data: [], error: null }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    })) as any;
    mocks.client = gone.client;
    await expect(deleteChatAttachmentFile(MARKER)).resolves.toBe(true);
  });

  it("malformed legacy URLs parse to null and never reject cleanup", async () => {
    const malformed =
      "https://x.supabase.co/storage/v1/object/public/knowly-images/chat-attachments/t1/%E0%A4%A.pdf";
    expect(legacyChatAttachmentPath(malformed)).toBeNull();
    const { client, calls } = fakeClient();
    mocks.client = client;
    await expect(deleteChatAttachmentFile(malformed)).resolves.toBe(true);
    expect(calls).toEqual([]);
  });
});
