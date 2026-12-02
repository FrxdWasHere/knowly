/**
 * Image upload validation tests (Knowly 5.2.3).
 *
 * Only the pure validator is tested here — the upload functions talk
 * to Supabase Storage (bucket `knowly-images`, created by the 5.2.3
 * migration) and are covered by the "upload fails honestly" behaviour
 * in the UI instead.
 */
import { describe, expect, it } from "vitest";
import { MAX_IMAGE_BYTES, validateImageFile } from "./image-uploads";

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
