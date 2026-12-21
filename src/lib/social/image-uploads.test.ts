/**
 * Image upload validation tests (Knowly 5.2.3).
 *
 * Only the pure validator is tested here — the upload functions talk
 * to Supabase Storage (bucket `knowly-images`, created by the 5.2.3
 * migration) and are covered by the "upload fails honestly" behaviour
 * in the UI instead.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_IMAGE_BYTES,
  deleteGroupIconFile,
  storagePathFromPublicUrl,
  uploadGroupIcon,
  validateImageFile,
} from "./image-uploads";

const mocks = vi.hoisted(() => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: null as any,
  demoActive: false,
}));

vi.mock("./social-client", () => ({
  getSocialClient: () => mocks.client,
  requireSocialUser: () => Promise.resolve({ ok: true, userId: "user-a" }),
  socialError: (error: string, message: string) => ({ ok: false, error, message }),
}));

vi.mock("./demo-social", () => ({
  isDemoSocialActive: () => Promise.resolve(mocks.demoActive),
}));

describe("validateImageFile", () => {
  it("accepts JPEG, PNG, WebP and GIF within 5 MB", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp", "image/gif"]) {
      expect(validateImageFile({ type, size: 1024 })).toEqual({ ok: true });
    }
    expect(validateImageFile({ type: "image/png", size: MAX_IMAGE_BYTES })).toEqual({
      ok: true,
    });
  });

  it("rejects non-image types", () => {
    expect(validateImageFile({ type: "application/pdf", size: 1024 })).toEqual({
      ok: false,
      error: "That is not an image — use a JPEG, PNG, WebP or GIF.",
    });
    expect(validateImageFile({ type: "video/mp4", size: 1024 }).ok).toBe(false);
  });

  it("rejects files over 5 MB", () => {
    expect(validateImageFile({ type: "image/png", size: MAX_IMAGE_BYTES + 1 })).toEqual({
      ok: false,
      error: "That image is too big — 5 MB max.",
    });
  });

  it("rejects empty files", () => {
    expect(validateImageFile({ type: "image/png", size: 0 })).toEqual({
      ok: false,
      error: "That file is empty.",
    });
  });
});

describe("storagePathFromPublicUrl (Item 74)", () => {
  const url =
    "https://example.supabase.co/storage/v1/object/public/knowly-images/group-icons/thread-1/abc.png";
  it("parses the storage path out of a bucket public URL", () => {
    expect(storagePathFromPublicUrl(url)).toBe("group-icons/thread-1/abc.png");
  });
  it("strips a query string", () => {
    expect(storagePathFromPublicUrl(`${url}?t=123`)).toBe("group-icons/thread-1/abc.png");
  });
  it("returns null for anything outside the bucket", () => {
    expect(storagePathFromPublicUrl("https://example.com/group-icons/x.png")).toBeNull();
    expect(storagePathFromPublicUrl("")).toBeNull();
  });
  it("returns null for non-group-icon paths — only icons are ever deleted", () => {
    expect(
      storagePathFromPublicUrl(
        "https://example.supabase.co/storage/v1/object/public/knowly-images/banners/user-a/abc.png",
      ),
    ).toBeNull();
  });
});

describe("deleteGroupIconFile (Item 74)", () => {
  beforeEach(() => {
    mocks.demoActive = false;
    mocks.client = {
      storage: {
        from: vi.fn(() => ({ remove: vi.fn(() => Promise.resolve({ data: [], error: null })) })),
      },
    };
  });

  it("removes the old icon path from the bucket", async () => {
    const remove = vi.fn(() => Promise.resolve({ data: [], error: null }));
    mocks.client = { storage: { from: vi.fn(() => ({ remove })) } };
    await deleteGroupIconFile(
      "https://example.supabase.co/storage/v1/object/public/knowly-images/group-icons/thread-1/old.png",
    );
    expect(remove).toHaveBeenCalledWith(["group-icons/thread-1/old.png"]);
  });

  it("no-ops for a null URL or a non-bucket URL", async () => {
    const remove = vi.fn();
    mocks.client = { storage: { from: vi.fn(() => ({ remove })) } };
    await deleteGroupIconFile(null);
    await deleteGroupIconFile("https://example.com/other.png");
    expect(remove).not.toHaveBeenCalled();
  });
});

describe("uploadGroupIcon demo guard (Item 74)", () => {
  it("refuses honestly in the demo instead of failing with Sign in", async () => {
    mocks.demoActive = true;
    const file = new File(["x"], "icon.png", { type: "image/png" });
    const result = await uploadGroupIcon(file, "thread-1");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("unavailable");
      expect(result.message).toMatch(/demo/i);
    }
  });
});
